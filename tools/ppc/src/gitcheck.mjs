import { parse } from 'yaml';
import { claimedGlobs, generatedGlobs, isGeneratedPath, isTestPath, testGlobs } from './testpaths.mjs';
import { matchesGlob } from './globs.mjs';
import { testsOpen } from './policy.mjs';
import { KEEP_REFS, sliceBranch } from './standards.mjs';
import { allPaths, changes, git, isBookkeeping, measure, projectPaths, resolve } from './gitmeasure.mjs';
import { mainBranch } from './worktrees.mjs';

export { isBookkeeping, measure };

/** The subjects that name each kind of audited commit (C12). `docs` names no slice, so its subject is not read. */
const KIND_SUBJECTS = { red: ['red'], green: ['green'], refactor: ['refactor'], build: ['build'], structural: ['structural', 'refactor'] };
/** Commit kinds that must leave the tests untouched: green and every kind of refactoring. */
const TESTS_LOCKED_KINDS = ['green', 'refactor', 'structural'];

// What `ppc init --apply` writes into a project: Spec Kit's folder, the skills and the hooks. They are the tool's, not the slice's.
const INSTALLED = /^(\.specify\/|\.claude\/skills\/|\.claude\/settings\.json$)/;
export const isInstalledPath = (path) => INSTALLED.test(path);

/**
 * The files a slice would change that belong to components it does not list (rule C09). Only components that declare `paths`
 * take part; tests, bookkeeping, generated files and files no component claims are free. `noPaths` when no component declares any.
 */
function foreignFiles(model, s, files, generated = []) {
  const testPaths = testGlobs(model.blueprint?.data);
  const claimed = (model.blueprint?.data.components ?? []).filter((c) => c.paths?.length);
  const foreign = new Map();
  const unowned = [];
  if (!claimed.length) return { foreign, unowned, noPaths: true };
  for (const p of files.filter((x) => !isBookkeeping(x) && !isTestPath(x, testPaths) && !isGeneratedPath(x, generated))) {
    const owners = claimed.filter((c) => c.paths.some((pattern) => matchesGlob(pattern, p))).map((c) => c.id);
    if (owners.length && !owners.some((id) => s.components.includes(id))) foreign.set(p, owners);
    if (!owners.length && isUnownedCode(p)) unowned.push(p);
  }
  return { foreign, unowned, noPaths: false };
}

// C11 (a warning): source code in a folder that no component's `paths` claim. Files at the root are configuration as a rule
// (vite.config.ts), and documentation, data and workflows are not code: a heuristic, so it warns and never holds a close up.
const CODE = /\.(m?[jt]sx?|cjs|cts|py|go|rs|java|kts?|rb|php|cs|swift|dart|vue|svelte|astro|sql|c|cc|cpp|h|hpp|css|scss|html)$/i;
const isUnownedCode = (path) => path.includes('/') && CODE.test(path) && !isInstalledPath(path) && !/^\.github\//.test(path);

/**
 * Before any code is written (found in the first real project, F-D8): which components the files a slice is about to change belong
 * to that the slice does not list. The same rule C09 applies at the close.
 */
export function touches(model, s, files) {
  const { foreign, noPaths } = foreignFiles(model, s, files, generatedGlobs(model.blueprint?.data));
  return { noPaths, foreign: Object.fromEntries(foreign), missing: [...new Set([...foreign.values()].flat())] };
}

/**
 * Paths with uncommitted changes (including untracked files), leaving out contract bookkeeping.
 * Throws when `root` is not inside a git repository.
 */
export function dirtyPaths(root) {
  const raw = git(root, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']);
  return projectPaths(root, raw.split('\0').filter(Boolean).map((record) => record.slice(3))).filter((path) => !isBookkeeping(path));
}

/** The full id of HEAD, or null outside a repository or before the first commit. */
export function headSha(root) {
  try {
    return git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).trim() || null;
  } catch {
    return null;
  }
}

/** The branch checked out, or null (outside a repository, or a detached HEAD). */
export function currentBranch(root) {
  try {
    return git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']).trim() || null;
  } catch {
    return null;
  }
}

/** Uncommitted changes under .architect/ (tracked or not). */
export function dirtyDesign(root) {
  const raw = git(root, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all', '--', '.architect']);
  return projectPaths(root, raw.split('\0').filter(Boolean).map((record) => record.slice(3)));
}

/** The text of a file of the project at a revision, or null when it is not there (`./`: the project may be a folder of its repository). */
function textAt(root, rev, path) {
  try {
    return git(root, ['show', `${rev}:./${path}`]);
  } catch {
    return null;
  }
}

const FRONT = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;
const frontOf = (text) => {
  const m = FRONT.exec(text ?? '');
  try {
    return m ? { data: parse(m[1]) ?? {}, body: m[2] } : null;
  } catch {
    return null;
  }
};
const revisionAt = (root, rev) => {
  try {
    return Number(parse(textAt(root, rev, '.architect/blueprint.yaml') ?? '')?.revision);
  } catch {
    return NaN;
  }
};
const isInterface = (path) => path === '.architect/ui.md' || path.startsWith('.architect/ui/');

/**
 * C08 over the whole slice: the design files that differ between where the slice began (`started_at`, written by `ppc start`) and its
 * end, when nothing allowed it. A change request that was applied raised the blueprint's revision (`ppc apply-change` checks it); naming
 * `app.check` changes nothing else in ui.md; a redraw that was due when the slice began (`redraw_before`) changes only the interface.
 */
function designChangedWithoutRequest(root, start, tip) {
  const changed = git(root, ['diff', '--relative', '--name-only', '-z', '--no-renames', start, tip, '--', '.architect']).split('\0').filter(Boolean);
  if (!changed.length || revisionAt(root, tip) > revisionAt(root, start)) return [];
  if (changed.every(isInterface)) {
    const before = frontOf(textAt(root, start, '.architect/ui.md'));
    if (before?.data.screens?.some((s) => s?.redraw_before)) return [];
    const after = frontOf(textAt(root, tip, '.architect/ui.md'));
    const withoutApp = (f) => JSON.stringify({ ...f.data, app: undefined, body: f.body });
    if (changed.length === 1 && before && after && withoutApp(before) === withoutApp(after)) return [];
  }
  return changed;
}

const BLUEPRINT = '.architect/blueprint.yaml';
const yamlAt = (root, rev, path) => {
  try {
    return parse(textAt(root, rev, path) ?? '') ?? null;
  } catch {
    return null;
  }
};
const decided = (v) => typeof v === 'string' && v.trim() !== '';

/** The change requests at a commit, by id. */
function requestsAt(root, rev) {
  let names = [];
  try {
    names = git(root, ['ls-tree', '--full-tree', '--name-only', '-z', `${rev}:./.sddpp/change-requests`]).split('\0').filter((f) => f.endsWith('.md'));
  } catch {
    // no change requests at that commit
  }
  return new Map(names.map((name) => frontOf(textAt(root, rev, `.sddpp/change-requests/${name}`))?.data).filter(Boolean).map((cr) => [cr.id, cr]));
}

/** The requests that may stand behind the revision raised at `sha` from `from`: accepted or applied there with their decided_by, and opened at
 * `from`, or at an earlier revision if nothing had applied them before this commit (two requests may be open at once). */
function requestsBehind(root, sha, from) {
  const before = requestsAt(root, `${sha}^`);
  return [...requestsAt(root, sha).values()]
    .filter((cr) => ['accepted', 'applied'].includes(cr.status) && decided(cr.decided_by) && cr.blueprint_revision != null)
    .filter((cr) => Number(cr.blueprint_revision) === from || (Number(cr.blueprint_revision) < from && before.get(cr.id)?.status !== 'applied'))
    .map((cr) => cr.id);
}

/** A person chose a cut in additions.yaml (decision: cut, decided_by) that this commit carried out (applied went true). */
function cutCarriedOut(root, sha) {
  const before = new Map((yamlAt(root, `${sha}^`, '.architect/additions.yaml')?.additions ?? []).map((a) => [a?.id, a]));
  return (yamlAt(root, sha, '.architect/additions.yaml')?.additions ?? []).some((a) => a?.decision === 'cut' && decided(a.decided_by) && a.applied === true && before.get(a.id)?.applied !== true);
}

/** Give a raise one request of its own, moving earlier raises to another of theirs if that frees one. `taken`: request → the requests its raise could use. */
function takeRequest(taken, options, tried = new Set()) {
  for (const id of options) {
    if (tried.has(id)) continue;
    tried.add(id);
    if (!taken.has(id) || takeRequest(taken, taken.get(id), tried)) {
      taken.set(id, options);
      return true;
    }
  }
  return false;
}

/**
 * C14: once a slice has started (the earliest `started_at`), each commit that changes the blueprint raises its revision, and a person
 * decided that revision (docs/enforcement.md, R1): each raise has a cut, or a change request that no other raise uses. Between slices the guard leaves the design open to the design phases, and this is what
 * keeps a budget, `generated_paths` or the default cycle from changing there unseen. Slices started before `started_at` existed: nothing.
 */
export function blueprintChanges(model, root) {
  const starts = model.slices.map((e) => e.data?.started_at).filter(Boolean).map((sha) => resolve(root, sha)).filter(Boolean);
  if (!starts.length) return [];
  const first = starts.find((a) => starts.every((b) => isAncestor(root, a, b)));
  if (!first) return [];
  const out = [];
  const taken = new Map();
  const commits = git(root, ['rev-list', '--reverse', '--first-parent', `${first}..HEAD`, '--', BLUEPRINT]).split('\n').filter(Boolean);
  for (const sha of commits) {
    const before = revisionAt(root, `${sha}^`);
    const after = revisionAt(root, sha);
    const short = sha.slice(0, 7);
    if (!(after > before)) out.push({ rule: 'C14', severity: 'error', file: BLUEPRINT, message: `${short} changes the blueprint without raising its revision, after a slice has started; the design changes through a change request a person decides (ppc change-request, then /pp-change), which raises the revision` });
    else if (!cutCarriedOut(root, sha) && !takeRequest(taken, requestsBehind(root, sha, before))) out.push({ rule: 'C14', severity: 'error', file: BLUEPRINT, message: `${short} raises the blueprint's revision from ${before} to ${after}, and no change request opened at revision ${before} or before, decided by a person (decided_by) and not used by another revision, stands behind it, nor a cut in additions.yaml; the design changes through a change request a person decides (ppc change-request, then /pp-change)` });
  }
  return out;
}

const SLICES = '.sddpp/slices';
const sliceId = (path) => /(?:^|\/)(SL-\d+)[^/]*\.md$/.exec(path)?.[1];

/**
 * C15: a commit that moves a slice to a newer design revision carries the signature `ppc reread` writes for that revision (docs/enforcement.md,
 * R23). Read from the commit that pinned the project to a version of ppc (`.sddpp/ppc-version`), so what was raised by hand before the
 * signature existed is left alone. A slice is known by its id: renaming its file, or deleting it and writing it again, does not make it new.
 */
export function unsignedRereads(model, root) {
  let pinned;
  try {
    pinned = git(root, ['log', '--first-parent', '--reverse', '--diff-filter=A', '--format=%H', '--', '.sddpp/ppc-version']).split('\n')[0];
  } catch {
    return []; // no commit yet
  }
  if (!pinned) return [];
  const read = (rev, path) => frontOf(textAt(root, rev, path))?.data;
  const atPin = new Map(git(root, ['ls-tree', '--name-only', '-z', pinned, `${SLICES}/`]).split('\0').filter(sliceId).map((path) => [sliceId(path), path]));
  const planned = new Map(); // the last revision each slice was planned or reread against
  const open = new Map();
  for (const sha of git(root, ['rev-list', '--reverse', '--first-parent', `${pinned}..HEAD`, '--', SLICES]).split('\n').filter(Boolean)) {
    const paths = git(root, ['diff', '--relative', '--name-only', '-z', '--no-renames', '--diff-filter=AM', `${sha}^`, sha, '--', SLICES]).split('\0').filter(sliceId);
    for (const path of paths) {
      const id = sliceId(path);
      const slice = read(sha, path);
      const now = Number(slice?.blueprint_revision);
      if (!Number.isInteger(now)) continue;
      if (!planned.has(id)) planned.set(id, atPin.has(id) ? Number(read(pinned, atPin.get(id))?.blueprint_revision) : now);
      const before = planned.get(id);
      open.delete(id); // what the latest commit says counts: putting the old revision back, or signing, settles it
      if (!(now > before)) continue;
      if (decided(slice.reread_by) && slice.reread_revision === now) planned.set(id, now);
      else open.set(id, { rule: 'C15', severity: 'error', file: path, message: `${sha.slice(0, 7)} moves ${id} from design revision ${before} to ${now} with no signature for ${now}: that says a person read what changed, so only \`ppc reread ${id}\` does it. Put blueprint_revision: ${before} back, then the person runs it` });
    }
  }
  return model.slices.map((e) => open.get(e.data?.id)).filter(Boolean);
}

/** A fix's `## Reproduction` section, unless it says the bug is not reproduced yet (then /pp-build stops and asks the person). */
function reproducible(body) {
  const section = /^##\s+Reproduction\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(body ?? '')?.[1];
  return section !== undefined && !/not reproduced yet/i.test(section);
}

function isAncestor(root, older, newer) {
  try {
    git(root, ['merge-base', '--is-ancestor', older, newer]);
    return true;
  } catch {
    return false;
  }
}

/** Hand-written test files that differ between two commits. */
function testPathsChanged(root, from, to, generated = [], testPaths = []) {
  const raw = git(root, ['diff', '--relative', '--name-only', '-z', '--no-renames', from, to]);
  return raw.split('\0').filter(Boolean).filter((p) => !isBookkeeping(p) && !isGeneratedPath(p, generated) && isTestPath(p, testPaths));
}

/**
 * Whether other slices account for all that happened to a file between two revisions: each commit that touched it, on any branch, is in
 * `audited`, and no merge left it different from all its parents (an edit made inside the merge), unless the person approved the tests of
 * another strict slice with that merge in (`settled`).
 */
function changedByOthers(root, from, to, path, { audited, settled }) {
  const commits = (...args) => git(root, ['rev-list', ...args]).split('\n').filter(Boolean);
  const touched = commits('--full-history', '--no-merges', `${from}..${to}`, '--', `:(literal)${path}`);
  if (!touched.length || touched.some((sha) => !audited.has(sha))) return false;
  return commits('--merges', `${from}..${to}`).filter((sha) => !approvedWith(root, sha, settled)).every((sha) => !git(root, ['diff-tree', '-r', '-c', '--no-commit-id', '--name-only', '--no-renames', '-z', sha, '--', `:(literal)${path}`]).trim());
}

/** Whether a merge was in when a person approved the tests of one of those strict slices, and not before that slice began. */
const approvedWith = (root, merge, settled) => settled.some((s) => isAncestor(root, merge, s.approved) && !isAncestor(root, merge, s.start));

/** What the other closed slices answer for: the commits their audits list, and from where to where a person approved the tests of the strict ones. */
function answeredElsewhere(model, root, id) {
  const others = model.slices.map((e) => e.data).filter((s) => s.id !== id && s.status === 'done' && s.audit);
  return {
    audited: new Set(others.flatMap((s) => s.audit.commits.map((c) => resolve(root, String(c.sha)))).filter(Boolean)),
    settled: others.map((s) => ({ start: s.started_at && resolve(root, s.started_at), approved: s.red_approved_at && resolve(root, s.red_approved_at) })).filter((s) => s.start && s.approved),
  };
}

/**
 * The test files of a slice that are not, at `tip`, as they were in the commit whose tests the person approved. Tests that came with the main
 * branch were approved or audited in the slice that wrote them. The ones this slice wrote before its approval stay locked whoever changed
 * them, so without `started_at`, which says where it began, nothing is let through.
 */
function lockedChanged(model, root, s, approved, tip) {
  const globs = [generatedGlobs(model.blueprint?.data), testGlobs(model.blueprint?.data)];
  const changed = testPathsChanged(root, approved, tip, ...globs);
  const start = s.started_at ? resolve(root, s.started_at) : null;
  if (!changed.length || !start || !isAncestor(root, start, approved)) return changed;
  const others = answeredElsewhere(model, root, s.id);
  const own = new Set(ownTests(model, root, start, approved, others));
  return changed.filter((p) => own.has(p) || !changedByOthers(root, approved, tip, p, others));
}

/** The test files the slice itself wrote before the person approved them. */
function ownTests(model, root, start, approved, others) {
  return testPathsChanged(root, start, approved, generatedGlobs(model.blueprint?.data), testGlobs(model.blueprint?.data)).filter((p) => !changedByOthers(root, start, approved, p, others));
}

/** The same for a closed slice at the commit its folder is on: what changed after the close is in no audit, so C06 does not see it. */
export function changedSinceApproval(model, root, s) {
  const approved = s.red_approved_at && resolve(root, s.red_approved_at);
  if (!approved || !isAncestor(root, approved, 'HEAD')) return [];
  return [...new Set([...lockedChanged(model, root, s, approved, 'HEAD'), ...(changedAfterClose(model, root, s)?.files ?? [])])];
}

/** What to ask the person to have changed in tests that are not the approved ones any more. It goes in a shell command, between double quotes. */
export function testsToKeep(files, branch = 'the main branch') {
  const names = files.slice(0, 3).filter((f) => /^[\w./@+-]{1,120}$/.test(f)).join(', ') || 'its approved tests';
  return `${names}: bring ${branch} in, keep what each slice tests, and have the result approved again`;
}

const listed = (root, ...args) => {
  try {
    return git(root, args).split('\n').filter(Boolean);
  } catch {
    return [];
  }
};
/** The id of a file at a revision or a tree, or null when it is not there. */
const blobAt = (root, rev, path) => listed(root, 'rev-parse', '--verify', '--quiet', `${rev}:./${path}`)[0] ?? null;

/** Whether a person or a chat, and not git, decided what a merge left in a file: a conflict, or a result git alone would not give. */
function settledByHand(root, merge, path) {
  const [, ...parents] = git(root, ['rev-list', '--parents', '-1', merge]).trim().split(' ');
  const [now, ...before] = [merge, ...parents].map((rev) => blobAt(root, rev, path));
  if (before.every((blob) => blob === now)) return false;
  let out;
  try {
    out = git(root, ['merge-tree', '--write-tree', '--name-only', '-z', ...parents]);
  } catch (error) {
    // 1 is a conflict; anything else, a git older than 2.38 or a merge of three: only a result unlike every parent can be told
    if (error.status !== 1 || !error.stdout) return !before.includes(now);
    out = error.stdout;
  }
  return blobAt(root, out.split('\0')[0], path) !== now; // in a conflict, git's own result is the file with its marks
}

/**
 * Where the work of a closed slice ends: the last commit of its branch, or the merge that brought it to the main branch. { end, joined }, or
 * null when the history does not say, as after a squash, or when it was built on the main branch itself.
 */
function whereItEnds(root, id, tip) {
  const branch = sliceBranch(id);
  const local = mainBranch(root);
  // a clone made by CI has no local main branch
  const main = [...(local ? [`refs/heads/${local}`, `refs/remotes/origin/${local}`] : []), 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master']
    .find((ref) => listed(root, 'rev-parse', '--verify', '--quiet', ref).length && isAncestor(root, tip, ref));
  const refs = (...args) => listed(root, 'for-each-ref', '--format=%(refname)', ...args, 'refs/heads', 'refs/remotes').filter((ref) => !ref.startsWith('refs/remotes/pull/'));
  const ofSlice = (ref) => ref === `refs/heads/${branch}` || /^refs\/remotes\/[^/]+\/(.*)$/.exec(ref)?.[1] === branch;
  const onBranch = currentBranch(root) === branch || (!currentBranch(root) && refs('--points-at', 'HEAD').some(ofSlice));
  if (!main && onBranch) return { end: headSha(root), joined: false };
  const line = main ?? 'HEAD';
  // the first commit of the main line that has the slice, when it came with a merge
  const has = new Set(listed(root, 'rev-list', '--ancestry-path', `${tip}..${line}`));
  const join = listed(root, 'rev-list', '--first-parent', '--reverse', `${tip}..${line}`).find((sha) => has.has(sha));
  if (!join) return null;
  // a pull request is tested in a merge that no branch has yet
  if (!isAncestor(root, tip, `${join}^1`)) return { end: join, joined: Boolean(main) || refs('--contains', join).length > 0 };
  // the main branch moved forward to the slice's branch, with no merge of its own
  const end = refs('--contains', tip).filter(ofSlice).find((ref) => isAncestor(root, ref, line));
  return end ? { end: resolve(root, git(root, ['rev-parse', end]).trim()), joined: true } : null;
}

/**
 * C17: the approved tests of a closed strict slice that somebody changed on its way to the main branch: a merge settled by hand, or a commit
 * no slice answers for. { files, joined }, or null. C06 reads up to the close, and no audit has what comes after it. What git merges alone is
 * left out: each side of it was approved or audited where it was written.
 */
function changedAfterClose(model, root, s, named = commitsBySlice(root)) {
  if (s.status !== 'done' || !s.audit || !s.started_at || !s.red_approved_at) return null;
  const [start, approved] = [s.started_at, s.red_approved_at].map((sha) => resolve(root, sha));
  const last = latestOf(root, s.audit.commits.map((c) => resolve(root, String(c.sha))).filter(Boolean));
  if (!start || !approved || !last || !isAncestor(root, last, 'HEAD') || !isAncestor(root, approved, 'HEAD')) return null;
  const from = isAncestor(root, last, approved) ? approved : last;
  const place = whereItEnds(root, s.id, from);
  if (!place) return null;
  const { end, joined } = place;
  const after = (...args) => listed(root, 'rev-list', '--ancestry-path', ...args);
  const merges = after('--merges', `${from}..${end}`);
  const others = answeredElsewhere(model, root, s.id);
  const answered = new Set([...others.audited, ...[...named.values()].flat()]); // C10 sees to it that a commit named for a slice is in its audit
  const files = ownTests(model, root, start, approved, others).filter((path) => {
    const now = blobAt(root, end, path);
    if (joined && blobAt(root, 'HEAD', path) !== now) return false; // it changed again since
    if (now !== blobAt(root, approved, path) && after('--no-merges', '--full-history', `${from}..${end}`, '--', `:(literal)${path}`).some((sha) => !answered.has(sha))) return true;
    return merges.some((sha) => !approvedWith(root, sha, others.settled) && settledByHand(root, sha, path));
  });
  return files.length ? { files, joined } : null;
}

/** The `test` script of package.json at a revision; undefined when there is no readable package.json. */
function testScriptAt(root, rev) {
  try {
    return JSON.parse(git(root, ['show', `${rev}:./package.json`])).scripts?.test ?? null;
  } catch {
    return undefined;
  }
}

/** The listed commit that all the others lead up to, or null when they do not form a line. */
export function latestOf(root, fulls) {
  return fulls.find((candidate) => fulls.every((other) => other === candidate || isAncestor(root, other, candidate))) ?? null;
}

/**
 * Checks every slice audit against the real git history. The audit is a claim; this makes it a fact.
 * Needs a schema-valid model (run validateModel first).
 * `tips` maps a slice id to the revision its work ends at when that is not its last listed commit
 * (`ppc finish` passes HEAD, so a commit made after the last listed one cannot slip through).
 */
/** The commits whose subject names a slice and a kind of commit that can change code (`build(SL-001): ...`), by slice id, oldest first. */
const CODE_COMMIT = /^(build|red|green|refactor|structural)\((SL-\d+)\)/;
function commitsBySlice(root) {
  const bySlice = new Map();
  let log;
  try {
    log = git(root, ['log', '--reverse', '--format=%H%x01%s', 'HEAD']);
  } catch {
    return bySlice; // no repository, or no commit yet
  }
  for (const line of log.split('\n')) {
    const [sha, subject] = line.split('\x01');
    const m = CODE_COMMIT.exec(subject ?? '');
    if (m) bySlice.set(m[2], [...(bySlice.get(m[2]) ?? []), sha]);
  }
  return bySlice;
}

/**
 * C16: the history says a slice was closed (`chore(SL-…): close slice`) and its record says it was not: `ppc finish` refused, or never ran.
 * Read against the record as it is now, so closing the slice settles it without rewriting history. A slice whose tests a person reopened after
 * that commit was closed when it said so.
 */
function falseCloses(model, root) {
  let log;
  try {
    log = git(root, ['log', '--format=%h%x01%s', 'HEAD']);
  } catch {
    return []; // no repository, or no commit yet
  }
  const said = new Map(); // slice id to the newest commit that says it is closed
  for (const line of log.split('\n')) {
    const [sha, subject] = line.split('\x01');
    const id = /^chore\((SL-\d+)\): close slice$/.exec(subject ?? '')?.[1];
    if (id && !said.has(id)) said.set(id, sha);
  }
  const reopened = (s) => s.tests_changes?.some((c) => c.phase === 'closed' && isAncestor(root, said.get(s.id), c.at));
  return model.slices.filter(({ data: s }) => said.has(s.id) && !['done', 'dropped'].includes(s.status) && !reopened(s)).map(({ file, data: s }) => ({ rule: 'C16', severity: 'error', file,
    message: `${s.id}: ${said.get(s.id)} says the slice is closed, but its status is ${s.status}: close it with ppc finish and commit the record again` }));
}

export function checkGit(model, root, { tips = new Map() } = {}) {
  const out = [];
  const add = (rule, file, message, severity = 'error') => out.push({ rule, severity, file, message });

  const generated = generatedGlobs(model.blueprint?.data);
  const testPaths = testGlobs(model.blueprint?.data);
  const named = commitsBySlice(root);
  for (const { file, data: s, body } of model.slices) {
    if (!s.audit) continue;
    let production = 0;
    let documentation = 0;
    let tested = 0;
    let allFound = true;
    const first = {};
    const found = [];
    let lastRed = null;
    const order = []; // each listed commit with whether it changes tests and production code, for C13
    const reported = new Set(); // paths C02 already flagged, so C06 does not repeat them

    for (const { sha, kind } of s.audit.commits) {
      const m = measure(root, sha, generated, testPaths, claimedGlobs(model.blueprint?.data));
      if (!m) {
        add('C01', file, `${s.id}: commit ${sha} was not found in git history. If the slice was squashed or rebased: git fetch origin '${KEEP_REFS}/*:${KEEP_REFS}/*', or, in a clone that still has its commits, ppc keep ${s.id} and push the ref`);
        allFound = false;
        continue;
      }
      // C12: the kind is the one the commit's subject names, for this slice; the audit only copies it. Only slices started since
      // `started_at` exists: older ones were closed under any subject, and `ppc finish` refuses on any error of the project.
      const subject = git(root, ['log', '-1', '--format=%s', m.full]).trim();
      const names = KIND_SUBJECTS[kind];
      if (s.started_at && names && !names.some((name) => subject.startsWith(`${name}(${s.id})`))) add('C12', file, `${s.id}: ${sha} is listed as ${kind}, but its subject is "${subject}"; an audited ${kind} commit is named ${names.map((n) => `${n}(${s.id}): …`).join(' or ')}. List it under the kind its subject names, or leave it out`);
      first[kind] ??= m.full;
      found.push(m.full);
      if (kind === 'red') lastRed = m.full;
      production += m.production_lines;
      documentation += m.documentation_lines;
      tested += m.test_lines;
      const tests = m.files.filter((f) => isTestPath(f.path, testPaths)).map((f) => f.path);
      const productionFiles = m.files.filter((f) => !isTestPath(f.path, testPaths)).map((f) => f.path);
      order.push({ full: m.full, sha, tests: tests.length > 0, production: productionFiles.length > 0 });

      if (tests.length && TESTS_LOCKED_KINDS.includes(kind) && !(kind === 'refactor' && testsOpen(model, s))) {
        tests.forEach((p) => reported.add(p));
        add('C02', file, `${s.id}: ${sha} (${kind}) touches ${tests.join(', ')}; tests are locked after the red phase`);
      }
      // C08: the design belongs to Architect.PP; a build asks for a change instead of making it.
      const paths = allPaths(root, m.full);
      const design = paths.filter((p) => p.startsWith('.architect/'));
      if (design.length) add('C08', file, `${s.id}: ${sha} (${kind}) changes ${design.join(', ')}; the design is read-only for a build: open a change request (ppc change-request) and let Architect.PP revise it`);
      // C09: a slice changes the files of the components it lists. Only components that declare `paths` take part, and tests,
      // documentation and files no component claims are free.
      const { foreign, unowned, noPaths } = foreignFiles(model, s, paths, generated);
      if (!noPaths) {
        if (foreign.size) {
          const names = [...new Set([...foreign.values()].flat())];
          add('C09', file, `${s.id}: ${sha} (${kind}) changes ${[...foreign.keys()].join(', ')}, which belong to ${names.join(', ')}; the slice lists ${s.components.join(', ')}. List the component in the slice or leave the file alone`);
        }
        if (unowned.length) add('C11', file, `${s.id}: ${sha} (${kind}) changes ${unowned.join(', ')}, code that no component's paths claim: move it under a component, or ask for a change request that gives it one`, 'warning');
      }
      if (kind === 'red' && productionFiles.length) add('C03', file, `${s.id}: ${sha} (red) touches production code: ${productionFiles.join(', ')}`);
    }

    // C10: a commit named for this slice that changes hand-written code and is not in the audit (C06 does the same for test files only).
    for (const sha of named.get(s.id) ?? []) {
      if (found.includes(sha)) continue;
      const m = measure(root, sha, generated, testPaths);
      if (m?.files.length) add('C10', file, `${s.id}: ${sha.slice(0, 7)} is named for the slice and changes ${m.files.map((f) => f.path).join(', ')}, but it is not in the audit; list it, or the audit understates the slice`);
    }
    // Slices closed before 2026-12-30 counted documentation as production: that figure is still a true one.
    if (allFound && ![production, production + documentation].includes(s.audit.production_lines)) add('C04', file, `${s.id}: audit says ${s.audit.production_lines} production lines, git shows ${production}`);
    if (allFound && tested !== s.audit.test_lines) add('C04', file, `${s.id}: audit says ${s.audit.test_lines} test lines, git shows ${tested}`);
    // From the approved red commit to the end of the slice, no test (and not what `npm test` runs) may change,
    // whether or not the audit lists the commit that changed it.
    const tip = tips.has(s.id) ? resolve(root, tips.get(s.id) === 'HEAD' ? git(root, ['rev-parse', 'HEAD']).trim() : tips.get(s.id)) : latestOf(root, found);
    // C08 across the slice, for what the audit did not list (a listed commit that touches the design is reported above).
    const start = s.started_at ? resolve(root, s.started_at) : null;
    if (start && tip && isAncestor(root, start, tip) && !out.some((f) => f.rule === 'C08' && f.file === file)) {
      const changed = designChangedWithoutRequest(root, start, tip);
      if (changed.length) add('C08', file, `${s.id}: the design changed while the slice was in progress (${changed.join(', ')}, between ${start.slice(0, 7)} and ${tip.slice(0, 7)}), and no change request raised its revision; the design is read-only for a build: open a change request (ppc change-request) and let Architect.PP revise it`);
    }
    // The baseline is the commit the person approved, when `ppc approve-red` recorded it: a later commit made as red does not move it.
    const approvedAt = s.red_approved_at ? resolve(root, s.red_approved_at) : null;
    if (approvedAt) lastRed = approvedAt;
    if (lastRed && tip && isAncestor(root, lastRed, tip)) {
      const changed = lockedChanged(model, root, s, lastRed, tip).filter((p) => !reported.has(p));
      if (changed.length) add('C06', file, `${s.id}: ${changed.join(', ')} changed between the red commit ${lastRed.slice(0, 7)} and ${tip.slice(0, 7)}; the approved tests are locked`);
      const before = testScriptAt(root, lastRed);
      const after = testScriptAt(root, tip);
      if (before && after !== undefined && before !== after) add('C07', file, `${s.id}: the test script in package.json changed from "${before}" to "${after ?? '(none)'}" after the red commit`);
    }
    // C13: in the light cycle a fix starts from the test that reproduces its bug, committed before any production code (the strict cycle
    // orders it with C03 and C05). Only slices started since `started_at` exists, and not a bug its slice says is not reproduced yet.
    if (s.type === 'fix' && s.started_at && !first.red && reproducible(body)) {
      const inHistory = [...order].sort((a, b) => (a.full === b.full ? 0 : isAncestor(root, a.full, b.full) ? -1 : 1));
      const firstCode = inHistory.findIndex((c) => c.production);
      if (firstCode !== -1 && !inHistory.slice(0, firstCode).some((c) => c.tests && !c.production)) {
        add('C13', file, `${s.id} is a fix: the commit with the test that reproduces the bug comes first, with no production code; ${inHistory[firstCode].sha} changes production code and no test-only commit of the slice comes before it`);
      }
    }
    if (first.red && first.green && !isAncestor(root, first.red, first.green)) add('C05', file, `${s.id}: the red commit ${first.red.slice(0, 7)} is not an ancestor of the green commit ${first.green.slice(0, 7)}`);
  }
  for (const { file, data: s } of model.slices) {
    const { files, joined } = changedAfterClose(model, root, s, named) ?? {};
    if (!files) continue;
    const what = `${s.id}: ${files.join(', ')} changed after the slice closed, in a merge settled by hand or a commit no slice answers for, and nobody approved the result`;
    if (joined) add('C17', file, `${what}. It is already in main: read what those tests check now, and put right what is wrong in a new slice`, 'warning');
    else add('C17', file, `${what}. A person decides: on the branch ${sliceBranch(s.id)}, ppc ask ${s.id} --change-tests "${testsToKeep(files)}"`);
  }
  out.push(...blueprintChanges(model, root));
  out.push(...unsignedRereads(model, root));
  out.push(...falseCloses(model, root));
  return out;
}
