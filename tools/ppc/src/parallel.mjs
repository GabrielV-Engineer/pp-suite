// Several slices at once, in the assisted and automatic paces (docs/parallel-plan.md, PAR-10): which ones can go together, and a folder of
// its own for each, ready to work in. It approves nothing: that happens in the slice's folder. A folder is made and never removed here.

import { spawnSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path';
import { listed, room } from './autonomy.mjs';
import { loadProject } from './load.mjs';
import { git, projectPaths } from './gitmeasure.mjs';
import { currentBranch } from './gitcheck.mjs';
import { LifecycleError, loadValid } from './lifecycle.mjs';
import { PACE_FILE, paceFolder, readPace } from './pace.mjs';
import { redrawFirst } from './policy.mjs';
import { howJoined, sliceBranch } from './standards.mjs';
import { placeEnv, runLogged } from './suite.mjs';
import { folderRecord, mainBranch, otherWorktrees, slicesElsewhere, writeFolderRecord } from './worktrees.mjs';

const fail = (message) => {
  throw new LifecycleError(message);
};
/** More than three at once were never tried with real chats. */
export const MOST = 3;
const STEP_MINUTES = 15;

const waitsFor = (s, byId) => (s.depends_on ?? []).filter((d) => byId.get(d)?.status !== 'done');
const common = (a, b) => (a.components ?? []).filter((c) => (b.components ?? []).includes(c));

/** The slices that are being worked on now: the one in this folder, and each one in progress or prepared in another worktree. */
function openSlices(model) {
  const here = model.slices.filter((s) => s.data.status === 'in_progress').map((s) => ({ slice: s.data.id, folder: model.root, status: 'in_progress', ready: true }));
  const others = [...slicesElsewhere(model.root)].filter(([, w]) => w.status !== 'done').map(([slice, w]) => ({ slice, folder: w.folder, status: w.status, ready: folderRecord(w.folder)?.ready ?? true }));
  return [...here, ...others].sort((a, b) => a.slice.localeCompare(b.slice));
}

/** The slices closed in a folder of their own that `ppc parallel finish` would take. With a pull request, only once it is merged. */
function toFinish(model, elsewhere) {
  const here = howJoined(model.standards?.data?.standards) === 'here';
  const closed = [...elsewhere].filter(([id, w]) => w.status === 'done' && w.removable && (currentBranch(w.folder) === sliceBranch(id) || folderRecord(w.folder)?.slice === id)).map(([id]) => id);
  return closed.filter((id) => here || model.slices.find((s) => s.data.id === id)?.data.status === 'done').sort();
}

/**
 * What can be built side by side now: `open`, the slices under way; `group`, up to three with those, that wait for nothing and share no
 * component with each other or with an open one; `shared`, the rest that wait for nothing, each with what it shares and with whom. Sharing a
 * component is a hint and not a proof (docs/parallel-spike.md), so the person may still choose those. `finish`: closed in a folder of their own, to join
 * or, when the main branch has them, to clear up. The slices of a list the person handed over go first, and no more of them than its stop
 * leaves room for. `only`: which slices to look at.
 */
export function propose(model, only = () => true) {
  const slices = model.slices.map((s) => s.data);
  const byId = new Map(slices.map((s) => [s.id, s]));
  const elsewhere = slicesElsewhere(model.root);
  const open = openSlices(model);
  const group = [];
  const shared = [];
  const can = slices.filter((s) => ['ready', 'planned'].includes(s.status) && !waitsFor(s, byId).length && !elsewhere.has(s.id) && !redrawFirst(model, s).length && (only ?? (() => true))(s));
  const list = listed(model);
  const inList = (s) => Boolean(list?.has(s.id)) && s.status === 'planned';
  let places = list ? room(model) - open.filter((o) => o.status === 'prepared' && list.has(o.slice)).length : 0;
  for (const s of can.sort((a, b) => Number(b.status === 'ready') - Number(a.status === 'ready') || Number(inList(b)) - Number(inList(a)) || a.id.localeCompare(b.id))) {
    const together = [...open.map((o) => o.slice), ...group].map((id) => ({ slice: id, components: common(s, byId.get(id) ?? {}) })).filter((w) => w.components.length);
    if (inList(s) && places <= 0) continue; // it could not start
    if (together.length) shared.push({ slice: s.id, with: together });
    else if (open.length + group.length < MOST) {
      group.push(s.id);
      if (inList(s)) places -= 1;
    }
  }
  return { open, group, shared, finish: toFinish(model, elsewhere) };
}

/** The proposal, as `ppc next` carries it: only when it says something a single chat does not already have. */
export function worthSaying(p) {
  const start = p.group.length && (p.open.length || p.group.length > 1) ? { group: p.group, command: `ppc parallel start ${p.group.join(' ')}` } : undefined;
  return start || p.finish.length ? { ...start, ...(p.finish.length ? { finish: p.finish } : {}) } : undefined;
}

export function renderProposal(model, p, pace) {
  const title = (id) => model.slices.find((s) => s.data.id === id)?.data.title ?? '';
  const out = [];
  if (p.open.length) out.push('Under way:', ...p.open.map((o) => `  ${o.slice} "${title(o.slice)}": ${o.status === 'prepared' ? (o.ready ? 'its folder is ready' : 'its folder is not finished') : 'in progress'}, in ${o.folder}`), '');
  if (p.finish.length) out.push('Closed in a folder of its own:', ...p.finish.map((id) => `  ${id} "${title(id)}"${pace === 'manual' ? '' : `: ppc parallel finish ${id}`}`), '');
  if (p.group.length) out.push(p.open.length || p.group.length > 1 ? 'Can go side by side, with no component in common:' : 'Can start now:', ...p.group.map((id) => `  ${id} "${title(id)}"`), '');
  if (p.shared.length) out.push('Wait for nothing, but share a component, so joining them is more likely to conflict:', ...p.shared.map((s) => `  ${s.slice} "${title(s.slice)}": ${s.with.map((w) => `${w.components.join(', ')} with ${w.slice}`).join('; ')}`), '');
  if (!p.group.length && !p.shared.length) out.push('No other slice can start now.', '');
  if (p.open.length >= MOST) out.push(`${MOST} are under way, which is the most at once.`, '');
  else if (pace === 'manual') out.push('The pace is manual, so you make the folders (docs/how-to-use.md, step 13). For ppc to make them: ppc ask pace', '');
  else if (p.group.length) out.push(`To make a folder for each: ppc parallel start ${p.group.join(' ')}`, '');
  return `${out.join('\n').trimEnd()}\n`;
}

// ── making the folders ────────────────────────────────────────────

const nul = (text) => text.split('\0').filter(Boolean);
export const LOCKS = {
  'package-lock.json': 'npm ci', 'npm-shrinkwrap.json': 'npm ci', 'pnpm-lock.yaml': 'pnpm install --frozen-lockfile', 'yarn.lock': 'yarn install --frozen-lockfile',
  'bun.lock': 'bun install --frozen-lockfile', 'bun.lockb': 'bun install --frozen-lockfile', 'uv.lock': 'uv sync --frozen', 'poetry.lock': 'poetry install', 'Gemfile.lock': 'bundle install', 'composer.lock': 'composer install',
};

/** The command that installs what the project's lock files name, or null: one for each folder that has one, from the files git tracks. */
export function installFromLocks(root) {
  let files;
  try {
    files = nul(git(root, ['ls-files', '-z']));
  } catch {
    return null;
  }
  const byFolder = new Map();
  for (const f of files.filter((x) => Object.hasOwn(LOCKS, posix.basename(x)) && /^[\w./-]+$/.test(x))) if (!byFolder.has(posix.dirname(f))) byFolder.set(posix.dirname(f), LOCKS[posix.basename(f)]);
  const steps = [...byFolder].sort(([a], [b]) => a.localeCompare(b)).map(([folder, command]) => (folder === '.' ? command : `(cd ${folder} && ${command})`));
  return steps.length ? steps.join(' && ') : null;
}

const HOOKS = ['.claude', '.specify'];

/** Changes git has not got, in what a new folder needs from a commit: the design, the plan, and what keeps the guard running. */
function missingFromGit(root) {
  const paths = nul(git(root, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', '.architect', '.sddpp', 'CLAUDE.md', ...HOOKS])).map((r) => r.slice(3));
  return projectPaths(root, paths).filter((p) => !p.includes('__pycache__/') && !p.endsWith(PACE_FILE)); // the pace is read in the main folder
}

/** pp-suite's own files, and where Claude Code keeps worktrees: never copied, whatever `.worktreeinclude` says. An answer copied would count twice. */
const NEVER = /(^|\/)(\.sddpp|\.git|\.claude\/worktrees)(\/|$)/;

/** The ignored files `.worktreeinclude` names (Claude Code's own file, with the syntax of .gitignore), relative to the repository; and the `.env` files it does not. */
function ignoredFiles(top) {
  const list = (...exclude) => nul(git(top, ['ls-files', '--others', '--ignored', '-z', ...exclude]));
  const env = nul(git(top, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'])).filter((f) => /(^|\/)\.env[^/]*$/.test(f));
  const named = existsSync(join(top, '.worktreeinclude')) ? list('--exclude-from=.worktreeinclude').filter((f) => !f.endsWith('/') && !NEVER.test(f)) : [];
  const ignored = named.length ? spawnSync('git', ['check-ignore', '-z', '--stdin'], { cwd: top, input: named.join('\0'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout : '';
  const copy = nul(ignored);
  return { copy, forgotten: env.filter((f) => !copy.includes(f)) };
}

/** Copy them, never over a file that is there. Returns the names copied and the links left out because they lead outside the repository. */
function copyIgnored(top, target, files) {
  const inside = (path) => !relative(top, path).startsWith('..') && resolve(path) !== resolve(top);
  const copied = [];
  const left = [];
  for (const file of files) {
    const from = join(top, file);
    const to = join(target, file);
    if (lstatSync(to, { throwIfNoEntry: false })) continue;
    mkdirSync(dirname(to), { recursive: true });
    if (lstatSync(from).isSymbolicLink()) {
      let real;
      try {
        real = realpathSync(from);
      } catch {
        real = null; // a broken link is of no use there either
      }
      if (!real || !inside(real) || readlinkSync(from).startsWith(sep)) {
        left.push(file);
        continue;
      }
      symlinkSync(readlinkSync(from), to);
    } else copyFileSync(from, to, constants.COPYFILE_EXCL);
    copied.push(file);
  }
  return { copied, left };
}

/** Run one command of the project in a slice's folder. What it prints may hold a secret, so it goes to a file in git's own folder. */
export function runStep(place, name, command, minutes = STEP_MINUTES) {
  const failure = runLogged(place.folder, name, command, { minutes, env: placeEnv(place) });
  return failure && `${place.slice}: ${name} failed (${failure.how}). Its folder stays, and what the command printed is in ${failure.log}`;
}

/** `ppc parallel start <slice>...`: a worktree beside the project for each, from the local main branch, with what git leaves out. */
export function startFolders(root, ids) {
  const setting = readPace(root);
  if (setting.problem) fail(`the pace cannot be read: ${setting.problem}`);
  if (setting.pace === 'manual') fail('the pace is manual, so you make the folders yourself (docs/how-to-use.md, step 13). For ppc to make them, change the pace: ppc ask pace');
  const main = paceFolder(root);
  if (main !== root) fail(`folders are made from the project's main folder: ${main}`);
  if (!ids.length) fail('name the slices: ppc parallel start SL-001 SL-002 (ppc parallel says which can go together)');
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) fail(`${twice} is named twice`);
  const branch = mainBranch(root);
  if (!branch) fail('git does not say which is the main branch: there is no origin/HEAD, main or master');
  if (currentBranch(root) !== branch) fail(`this folder has to be on the main branch, ${branch}, which is where the slices start and are joined`);

  const model = loadValid(root);
  const byId = new Map(model.slices.map((s) => [s.data.id, s.data]));
  const busy = model.slices.find((s) => s.data.status === 'in_progress');
  if (busy) fail(`${busy.data.id} is in progress in this folder; finish it first, or the new folders would start with it`);
  const dirty = missingFromGit(root);
  if (dirty.length) fail(`the new folders start from a commit, and would lack these changes; commit them first:\n  ${dirty.slice(0, 8).join('\n  ')}`);

  const top = git(root, ['rev-parse', '--show-toplevel']).trim();
  const inside = git(root, ['rev-parse', '--show-prefix']).replace(/\/?\n$/, '');
  const elsewhere = slicesElsewhere(root);
  const records = otherWorktrees(root).map((w) => ({ ...w, ...folderRecord(w.folder) }));
  const plans = ids.map((id) => {
    const s = byId.get(id) ?? fail(`unknown slice ${id}`);
    const unfinished = records.find((r) => r.slice === id && r.ready === false);
    if (unfinished) return { slice: id, top: unfinished.top, folder: unfinished.folder, number: unfinished.number, main: root, again: true };
    const taken = elsewhere.get(id);
    if (taken) fail(`${id} already has a folder${taken.status === 'done' ? ', where it is closed' : ''}: ${taken.folder}`);
    if (!['ready', 'planned'].includes(s.status)) fail(`${id} is ${s.status}; only a planned or ready slice can get a folder`);
    const waits = waitsFor(s, byId);
    if (waits.length) fail(`${id} waits for ${waits.join(', ')}, which ${waits.length === 1 ? 'is' : 'are'} not closed on ${branch}`);
    const redraw = redrawFirst(model, s);
    if (redraw.length) fail(`${id} builds ${redraw.map((r) => r.id).join(', ')}, whose mockup has to be redrawn first: /pp-design ui`);
    const target = join(dirname(top), `${basename(top)}-${id}`);
    if (lstatSync(target, { throwIfNoEntry: false })) fail(`${target} already exists; ppc does not write in a folder it did not make`);
    try {
      git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${sliceBranch(id)}`]);
    } catch {
      return { slice: id, top: target, folder: join(target, inside), main: root };
    }
    return fail(`the branch ${sliceBranch(id)} already exists: join it, or delete it if its work is not wanted`);
  });
  const fresh = plans.filter((p) => !p.again);
  if (openSlices(model).length + fresh.length > MOST) fail(`at most three slices at once, and ${openSlices(model).length} ${openSlices(model).length === 1 ? 'is' : 'are'} under way`);
  const found = setting.install === undefined ? installFromLocks(root) : null;
  if (found) fail(`nobody has said how a new folder gets its dependencies, and there is a lock file (${found}). The person decides once: ppc ask install`);

  const taken = new Set(records.map((r) => r.number).filter(Boolean));
  const out = [];
  const problems = [];
  for (const place of plans) {
    if (!place.again) {
      git(root, ['worktree', 'add', '-q', '-b', sliceBranch(place.slice), place.top, branch]);
      place.number = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((n) => !taken.has(n));
      taken.add(place.number);
      writeFolderRecord(place.folder, { slice: place.slice, number: place.number, ready: false });
    }
    const { copy, forgotten } = ignoredFiles(top);
    const { copied, left } = copyIgnored(top, place.top, copy);
    const problem = (setting.install && runStep(place, 'install', setting.install)) || (setting.prepare && runStep(place, 'prepare', setting.prepare));
    out.push(`${place.slice}: ${place.folder}`);
    if (copied.length) out.push(`  copied, ignored by git: ${copied.slice(0, 8).join(', ')}${copied.length > 8 ? ` and ${copied.length - 8} more` : ''}`);
    if (left.length) out.push(`  not copied, since the link leaves the project: ${left.join(', ')}`);
    if (forgotten.length) out.push(`  not there, and tests may need it: ${forgotten.join(', ')} (name it in .worktreeinclude to have it copied)`);
    if (problem) {
      problems.push(problem);
      out.push('  not ready');
      continue;
    }
    const loose = nul(git(place.top, ['status', '--porcelain', '-z', '--untracked-files=normal'])).map((r) => r.slice(3)).filter((p) => !p.includes('__pycache__'));
    if (loose.length) out.push(`  git sees these as changes of the slice; ignore them or remove them before it closes: ${loose.slice(0, 8).join(', ')}`);
    writeFolderRecord(place.folder, { slice: place.slice, number: place.number, ready: true });
    out.push(`  open a chat in that folder and type /pp ${place.slice}`);
  }
  if (setting.prepare === undefined) out.push('', 'These folders share the ports and any local database, so two copies of the app can clash. If the project can give each folder its own, name the command that does it: ppc ask prepare --command "<command>"');
  return { text: out.join('\n'), problems };
}

export const proposeFor = (root) => {
  const main = paceFolder(root);
  const model = loadProject(main);
  return { model, proposal: propose(model), pace: readPace(root).pace };
};
