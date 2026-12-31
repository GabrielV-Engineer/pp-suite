// Joining one closed slice to the local main branch and clearing up its folder (docs/parallel-plan.md, PAR-11). The merge commit is made and
// tested in the slice's own folder, so the main branch only ever moves to a commit that passed. Nothing is pushed and no branch is deleted.

import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, posix } from 'node:path';
import { bornAt, isAlive } from './chats.mjs';
import { folderArg } from './inboxall.mjs';
import { loadProject } from './load.mjs';
import { git } from './gitmeasure.mjs';
import { changedSinceApproval, checkGit, currentBranch, headSha } from './gitcheck.mjs';
import { LifecycleError } from './lifecycle.mjs';
import { MAP_DIR, MAP_MARKDOWN, mapModel, writeMap } from './map.mjs';
import { PACE_FILE, paceFolder, readPace } from './pace.mjs';
import { LOCKS, runStep } from './parallel.mjs';
import { isTestPath, testGlobs } from './testpaths.mjs';
import { customGit, howJoined, mergeSubject, sliceBranch } from './standards.mjs';
import { SUITE_MINUTES } from './suite.mjs';
import { validateModel } from './validate.mjs';
import { folderRecord, isAncestor, mainBranch, otherWorktrees, slicesElsewhere, writeFolderRecord } from './worktrees.mjs';

const fail = (message) => {
  throw new LifecycleError(message);
};
/** Refuse because approved tests would not be the ones joined, with what to ask the person (`ppc ask <slice> --change-tests`). */
function failTests(place, id, branch, files, why) {
  const names = files.slice(0, 3).filter((f) => /^[\w./@+-]{1,120}$/.test(f)).join(', ') || 'its approved tests';
  const words = `${names}: bring ${branch} in, keep what each slice tests, and have the result approved again`;
  const error = new LifecycleError(`${why}\n  ${some(files)}\nThe person approved other tests, so they decide. In this folder: ppc ask ${id} --change-tests "${words}"${folderArg(place.main, place.folder)}`);
  throw Object.assign(error, { words });
}
const nul = (text) => text.split('\0').filter(Boolean);
const some = (list) => `${list.slice(0, 8).join('\n  ')}${list.length > 8 ? `\n  and ${list.length - 8} more` : ''}`;
const CAPTURES = '.sddpp/ui-checks';

/** Run git, and say in one line why it refused. */
const tell = (folder, args) => {
  try {
    return git(folder, args).trim();
  } catch (error) {
    return fail(`git ${args[0]} refused in ${folder}: ${String(error.stderr || error.message).trim().split('\n').slice(0, 5).join('\n  ')}`);
  }
};

/** What git has not got in a folder, besides the caches a hook leaves. */
export const loose = (folder) => nul(git(folder, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'])).map((r) => r.slice(3)).filter((p) => !p.includes('__pycache__/'));

const statusOf = (model, id) => model.slices.find((s) => s.data.id === id)?.data;

/** One program at a time in a repository, for each name. A lock whose process is gone was left by a kill. `busy` says who has it. */
export function lock(root, name, busy) {
  const dir = join(git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), 'sddpp');
  const path = join(dir, `${name}.lock`);
  mkdirSync(dir, { recursive: true });
  const take = () => writeFileSync(path, `${process.pid} ${bornAt(process.pid)}`, { flag: 'wx' });
  try {
    take();
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const [number, ...born] = readFileSync(path, 'utf8').split(' ');
    const pid = Number(number);
    if (!(pid > 0) || isAlive({ pid, born: born.join(' ') })) // no number in it: another one is writing it now
      fail(`${busy(pid || 'unknown')}. If none is, remove ${path}`);
    rmSync(path, { force: true });
    try {
      take();
    } catch {
      fail(busy('unknown'));
    }
  }
  return () => rmSync(path, { force: true });
}

/** The slice's folder: on its branch, or the one `ppc` noted for it (its HEAD is loose while a join is being tested). */
function folderOf(root, id) {
  const places = otherWorktrees(root).filter((w) => !w.main && existsSync(w.folder));
  return places.find((w) => currentBranch(w.folder) === sliceBranch(id)) ?? places.find((w) => folderRecord(w.folder)?.slice === id);
}

/** The main folder can take a join: on the main branch, with nothing uncommitted and no slice open. Returns the project in it. */
function mainReady(root, branch) {
  if (currentBranch(root) !== branch) fail(`this folder has to be on the main branch, ${branch}, which is where the slice is joined`);
  const model = loadProject(root);
  const open = model.slices.find((s) => s.data.status === 'in_progress');
  if (open) fail(`${open.data.id} is in progress in this folder; finish it first`);
  const dirty = loose(root).filter((p) => !p.endsWith(PACE_FILE)); // the pace is read here whether it is committed or not
  if (dirty.length) fail(`this folder has changes git has not got; commit them or take them away first:\n  ${some(dirty)}`);
  return model;
}

/** Leave the slice's folder on its branch, as it was before the join began. Returns why it could not, if it could not. */
function backToBranch(place, id) {
  try {
    git(place.top, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD']);
    git(place.top, ['merge', '--abort']);
  } catch {
    // no merge was under way
  }
  try {
    if (currentBranch(place.top) !== sliceBranch(id)) tell(place.top, ['checkout', '-q', sliceBranch(id)]);
  } catch (error) {
    return `${place.folder} could not go back to ${sliceBranch(id)}, and nothing in it was lost: ${error.message}`;
  }
  const { joining, ...record } = folderRecord(place.folder) ?? {};
  if (joining) writeFolderRecord(place.folder, record);
  return null;
}

/**
 * The merge commit of the slice on `base`, made and checked out in its folder; no branch has it yet. Its files are those of the slice with the
 * main branch brought in, and its first parent is the main branch.
 */
function mergeCommit(place, slice, base, branch) {
  const tip = headSha(place.top);
  tell(place.top, ['checkout', '-q', '--detach']);
  let refused;
  try {
    git(place.top, ['merge', '-q', '--no-ff', '--no-commit', base]);
  } catch (error) {
    refused = String(error.stderr || error.stdout || error.message).trim();
  }
  const conflicts = nul(git(place.top, ['diff', '--name-only', '--diff-filter=U', '-z']));
  const map = git(place.folder, ['ls-files', '--full-name', '-z', '--', MAP_MARKDOWN]).split('\0')[0];
  const others = conflicts.filter((f) => f !== map);
  const inFolder = (f) => posix.relative(git(place.folder, ['rev-parse', '--show-prefix']).trim(), f);
  if (slice.red_approved_at && others.length && others.every((f) => isTestPath(inFolder(f), testGlobs(loadProject(place.main).blueprint?.data)))) {
    failTests(place, slice.id, branch, others.map(inFolder), `${slice.id} and ${branch} both changed these tests and they conflict, so it was not joined and nothing changed:`);
  }
  if (others.length) fail(`${slice.id} conflicts with ${branch}, so it was not joined and nothing changed:\n  ${some(others)}\nBring ${branch} into its branch in ${place.folder} (git merge ${branch}), settle those files there, commit, and run this again`);
  if (refused && !conflicts.length) fail(`git could not merge ${branch} into ${slice.id}: ${refused}`);
  if (map && !isAncestor(place.top, base, tip)) {
    // ppc writes that whole file from the slices, and now there are more of them
    const model = loadProject(place.folder);
    writeMap(place.folder, mapModel(model, validateModel(model)));
    tell(place.folder, ['add', '--', MAP_MARKDOWN]);
  }
  const tree = tell(place.top, ['write-tree']);
  let sign = [];
  try {
    if (git(place.top, ['config', '--type=bool', 'commit.gpgsign']).trim() === 'true') sign = ['-S'];
  } catch {
    // not set
  }
  const commit = tell(place.top, ['commit-tree', tree, ...sign, '-p', base, '-p', tip, '-m', mergeSubject(slice)]);
  if (currentBranch(place.top)) fail(`something else changed the branch of ${place.folder} meanwhile; run this again`);
  // a loose HEAD, and the files are already those of that commit: nothing on disk is written over
  tell(place.top, ['update-ref', '--no-deref', 'HEAD', commit]);
  tell(place.top, ['merge', '--quit']);
  return { commit, tip };
}

/** The contract and the whole history, then the project's tests, on the commit that would become the main branch. */
function prove(place, id, setting, { commit, tip }, branch) {
  const model = loadProject(place.folder);
  const changed = changedSinceApproval(model, place.folder, statusOf(model, id));
  if (changed.length) failTests(place, id, branch, changed, `with ${branch} in it, these tests of ${id} are not the ones that were approved, so it was not joined:`);
  const wrong = [...validateModel(model), ...checkGit(model, place.folder)].filter((f) => f.severity === 'error');
  if (wrong.length) fail(`${id} joined to the main branch would leave ${wrong.length} ${wrong.length === 1 ? 'error' : 'errors'}, so it was not joined:\n  ${some(wrong.map((f) => `${f.rule} ${f.file}: ${f.message}`))}`);
  const locks = nul(git(place.top, ['diff', '--name-only', '-z', tip, commit])).some((f) => Object.hasOwn(LOCKS, posix.basename(f)));
  const step = { ...place, slice: id };
  const problem = (locks && setting.install && runStep(step, 'install', setting.install)) || runStep(step, 'test', setting.test, SUITE_MINUTES);
  if (problem) fail(`it was not joined, because with the main branch in it the tests do not pass. ${problem}`);
}

const filesUnder = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)).map((f) => posix.join(e.name, f)) : [e.name])) : []);
const same = (a, b) => {
  const [x, y] = [a, b].map((f) => lstatSync(f, { throwIfNoEntry: false }));
  return Boolean(x?.isFile() && y?.isFile() && x.size === y.size && readFileSync(a).equals(readFileSync(b)));
};

/** The captures of the real app that are not in git go to the main folder: never over another one, and compared after the copy. */
function keepCaptures(place, id) {
  const tracked = new Set(nul(git(place.folder, ['ls-files', '-z', '--', CAPTURES])));
  let kept = 0;
  for (const file of filesUnder(join(place.folder, CAPTURES)).map((f) => posix.join(CAPTURES, f)).filter((f) => !tracked.has(f))) {
    const from = join(place.folder, file);
    if (!lstatSync(from).isFile()) continue; // a link is named with the files that stay
    const ext = extname(file);
    const names = [file, ...[...Array(9).keys()].map((n) => `${file.slice(0, file.length - ext.length)}.${id}${n ? `-${n + 1}` : ''}${ext}`)];
    const free = names.find((n) => same(from, join(place.main, n)) || !lstatSync(join(place.main, n), { throwIfNoEntry: false }));
    if (!free) continue; // it stays, by name
    const to = join(place.main, free);
    if (!existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to, constants.COPYFILE_EXCL);
      kept += 1;
    }
    if (!same(from, to)) fail(`the copy of ${file} in ${place.main} is not the same as the one in ${place.folder}, so the folder stays`);
    place.saved.add(file);
  }
  return kept;
}

/** What a command makes again: dependencies, caches, builds and reports; and what pp-suite keeps for one session or draws again. */
const AGAIN = /(^|\/)(node_modules|__pycache__|\.venv|venv|dist|build|target|coverage|\.next|\.nuxt|\.svelte-kit|\.turbo|\.cache|\.parcel-cache|\.vite|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.gradle|playwright-report|test-results)\/|(\.tsbuildinfo|\.pyc|\/\.eslintcache|\/\.coverage|\/\.DS_Store)$/;
const OURS = new RegExp(`(^|/)(\\.sddpp/(answers\\.jsonl|uses\\.jsonl|audit-input\\.json)|${MAP_DIR.replace('.', '\\.')}/.*)$`);

/** The files that git ignores in the slice's folder and are nowhere else. */
function onlyThere(place, mainTop) {
  const prefix = git(place.folder, ['rev-parse', '--show-prefix']).trim();
  return nul(git(place.top, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']))
    .filter((f) => !AGAIN.test(`/${f}`) && !OURS.test(f) && !(f.startsWith(prefix) && place.saved.has(f.slice(prefix.length))) && !same(join(place.top, f), join(mainTop, f)));
}

/** Remove the folder of a slice that is in the main branch, unless something in it would be lost. The branch stays. */
function clearUp(place, id, mainTop) {
  const dirty = loose(place.top);
  if (dirty.length) return [`Its folder stays, because it has changes git has not got: ${dirty.slice(0, 8).join(', ')}`, `  ${place.folder}`];
  const kept = keepCaptures(place, id);
  const out = kept ? [`${kept} ${kept === 1 ? 'capture' : 'captures'} of the real app kept in ${join(place.main, CAPTURES)}`] : [];
  const alone = onlyThere(place, mainTop);
  if (alone.length) {
    return [...out, `Its folder stays, because git ignores these files and they are nowhere else: ${alone.slice(0, 8).join(', ')}${alone.length > 8 ? ` and ${alone.length - 8} more` : ''}`, `  ${place.folder}`,
      `Move or delete them, then run ppc parallel finish ${id} again`];
  }
  // git refuses a folder with a file it does not know, even a cache
  const caches = new Set(nul(git(place.top, ['ls-files', '--others', '--exclude-standard', '-z'])).filter((f) => f.includes('__pycache__/')).map((f) => f.slice(0, f.indexOf('__pycache__/') + 11)));
  for (const c of caches) rmSync(join(place.top, c), { recursive: true });
  try {
    git(place.main, ['worktree', 'remove', place.top]); // never by force
  } catch (error) {
    return [...out, `Its folder stays, because git would not remove it: ${String(error.stderr || error.message).trim()}`];
  }
  return [...out, `Its folder is gone (${place.top}); its branch ${sliceBranch(id)} stays`];
}

/** `ppc parallel finish <slice>`: join it if it is not joined, and clear up its folder unless `keepFolder` says a chat is still in it. */
export function finishFolder(root, ids, { keepFolder = false } = {}) {
  const setting = readPace(root);
  if (setting.problem) fail(`the pace cannot be read: ${setting.problem}`);
  if (setting.pace === 'manual') fail('the pace is manual, so you join the slices yourself (docs/how-to-use.md, step 13). For ppc to do it, change the pace: ppc ask pace');
  const main = paceFolder(root);
  if (main !== root) fail(`slices are joined from the project's main folder: ${main}`);
  if (ids.length !== 1) fail('name one slice: ppc parallel finish SL-001');
  const [id] = ids;
  const branch = mainBranch(root);
  if (!branch) fail('git does not say which is the main branch: there is no origin/HEAD, main or master');

  const release = lock(root, 'join', (pid) => `another slice is being joined now (process ${pid}); run this again when it ends`);
  try {
    const found = folderOf(root, id);
    if (!found) fail(`${id} has no folder of its own on the branch ${sliceBranch(id)}${slicesElsewhere(root).has(id) ? `; it is in ${slicesElsewhere(root).get(id).folder}, on another branch` : ''}`);
    const place = { ...found, main: root, number: folderRecord(found.folder)?.number ?? '', saved: new Set() };
    const left = folderRecord(place.folder)?.joining && backToBranch(place, id); // a join that was killed
    if (left) fail(left);
    const slice = statusOf(loadProject(place.folder), id);
    if (slice?.status !== 'done') fail(`${id} is not closed in ${place.folder}: it is ${slice?.status ?? 'not in its plan'}. Close it there first (/pp-audit ${id})`);
    const dirty = loose(place.top);
    const mine = mainReady(root, branch);
    const how = howJoined(mine.standards?.data?.standards);
    const inMain = isAncestor(root, `refs/heads/${sliceBranch(id)}`, `refs/heads/${branch}`) || (how !== 'here' && statusOf(mine, id)?.status === 'done');
    const out = [];
    if (inMain) out.push(`${id} is in ${branch}`);
    else {
      if (dirty.length) fail(`${id} has changes git has not got; commit them in ${place.folder}, or take them away:\n  ${some(dirty)}`);
      if (currentBranch(place.top) !== sliceBranch(id)) fail(`${place.folder} is not on the branch ${sliceBranch(id)}`);
      const after = `Once it is merged and this folder has it (git pull), run ppc parallel finish ${id} again to clear up its folder`;
      if (how === 'request') fail(`this project joins by pull request, so ppc does not join ${sliceBranch(id)}. In ${place.folder}: /pp-pr ${id}. ${after}`);
      if (how === 'squash') fail(`this project joins by a squashed pull request, so ppc does not join ${sliceBranch(id)}. ${after}`);
      if (how === 'custom') fail(`this project has its own rule for git, so ppc does not join ${sliceBranch(id)}: ${customGit(mine.standards.data.standards)}. Join it as that says. ${after}`);
      if (!setting.test) fail('nobody has said which command runs all the tests, and nothing is joined without them. The person decides once: ppc ask test --command "<command>"');
      const base = headSha(root);
      writeFolderRecord(place.folder, { slice: id, ...folderRecord(place.folder), joining: true });
      try {
        const made = mergeCommit(place, slice, base, branch);
        prove(place, id, setting, made, branch);
        mainReady(root, branch);
        if (headSha(root) !== base) fail(`${branch} moved while the tests ran, so nothing was joined; run this again to test ${id} with what is new`);
        tell(root, ['merge', '-q', '--ff-only', made.commit]);
      } catch (error) {
        const stuck = backToBranch(place, id);
        if (stuck && error instanceof LifecycleError) error.message += `\n${stuck}`;
        throw error;
      }
      const stuck = backToBranch(place, id);
      out.push(`${id} is joined to ${branch}, on this machine only: nothing was pushed`, ...(stuck ? [stuck] : []));
    }
    if (keepFolder) out.push(`Its folder stays: ${place.folder}`, `When its chat is closed, in ${root}: ppc parallel finish ${id}`);
    else out.push(...clearUp(place, id, git(root, ['rev-parse', '--show-toplevel']).trim()));
    return { text: out.join('\n') };
  } finally {
    release();
  }
}
