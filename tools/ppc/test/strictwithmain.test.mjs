import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkGit } from '../src/gitcheck.mjs';
import { approveRed, approveSlice, finish, start, stop } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-04: a strict slice that brought in the main branch could not close, because C06 took the other slice's tests
// for its own changed. What C06 accepts now is attacked here: only a change every commit of which another closed slice's audit lists.

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = (dir, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git(dir, 'add', '--', ...Object.keys(files));
};
const commit = (dir, subject, files) => {
  put(dir, files);
  git(dir, 'commit', '-q', '-m', subject);
  return git(dir, 'rev-parse', 'HEAD');
};
const audit = (commits) => ({ commits, tests_added: 1, decisions: [], debt_created: [], deviations: [] });
const errors = (dir) => {
  const model = loadProject(dir);
  return [...validateModel(model), ...checkGit(model, dir)].filter((f) => f.severity === 'error');
};
const SHARED = 'tests/shared.test.ts';
const [OWN, OTHER] = ['tests/two.test.ts', 'tests/one.test.ts'];

/** SL-001 (in the main folder) and SL-002 (in a second worktree), both strict. SL-002 has its red approved and is green. */
function strictPair(t, tests = { [OWN]: 'two\n' }) {
  const r = repo(t);
  const edit = (path, change) => writeFileSync(join(r.dir, path), change(readFileSync(join(r.dir, path), 'utf8')));
  const two = loadProject(r.dir).slices.find((s) => s.data.id === 'SL-002');
  edit(two.file, (s) => s.replace(/^depends_on: .*\n/m, ''));
  if (two.data.status === 'planned') approveSlice(r.dir, 'SL-002', 'owner');
  r.commit('chore: settings', { [SHARED]: 'shared\n' });
  start(r.dir, 'SL-001');
  stop(r.dir, 'SL-001');
  r.commit('chore: records', {});
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, 'second');
  r.git('worktree', 'add', '-q', '-b', 'second', dir);
  start(dir, 'SL-002');
  const commits = [{ sha: commit(dir, 'red(SL-002): tests', tests), kind: 'red' }];
  approveRed(dir, 'owner');
  commits.push({ sha: commit(dir, 'green(SL-002): code', { 'backend/src/two.ts': 'two\n' }), kind: 'green' });
  return { main: r.dir, dir, commits };
}
/** SL-001 from start to close in the main folder; its red commit changes `tests`. */
function closeOther(main, tests = { [OTHER]: 'one\n', [SHARED]: 'shared, and one\n' }) {
  start(main, 'SL-001');
  const red = commit(main, 'red(SL-001): tests', tests);
  approveRed(main, 'owner');
  const green = commit(main, 'green(SL-001): code', { 'backend/src/one.ts': 'one\n' });
  finish(main, 'SL-001', audit([{ sha: red, kind: 'red' }, { sha: green, kind: 'green' }]));
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'chore(SL-001): close slice');
}
const bringMain = (dir) => git(dir, 'merge', '-q', '--autostash', '--no-edit', 'main');
const close = (dir, commits) => finish(dir, 'SL-002', audit(commits));

test('a strict slice that brought in another closed slice closes, joins the main branch, and stays right there', (t) => {
  const { main, dir, commits } = strictPair(t);
  closeOther(main);
  bringMain(dir);
  commits.push({ sha: commit(dir, 'green(SL-002): repair', { 'backend/src/two.ts': 'two, with one\n' }), kind: 'green' });
  close(dir, commits);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'chore(SL-002): close slice');
  git(main, 'merge', '-q', '--no-ff', 'second', '-m', 'merge(SL-002): the second');
  assert.deepEqual(errors(main), []);
});

test('the same when the other slice is merged into the folder where the strict one is open', (t) => {
  const { main, dir, commits } = strictPair(t);
  closeOther(main);
  git(main, 'switch', '-q', '--detach'); // the other worktree takes the branch over, as in the main folder of a real project
  git(dir, 'merge', '-q', '--autostash', '--no-ff', 'main', '-m', 'merge(SL-001): the first');
  assert.equal(close(dir, commits).slice, 'SL-002');
});

const refused = (dir, commits, path) => assert.throws(() => close(dir, commits), (e) => /C06/.test(e.message) && e.message.includes(path), path);

test('C06 still fires: a commit of its own after the merge, on its test or on one that came in', (t) => {
  for (const path of [OWN, OTHER, SHARED]) {
    const { main, dir, commits } = strictPair(t);
    closeOther(main);
    bringMain(dir);
    commit(dir, 'chore: tidy', { [path]: 'weaker\n' });
    refused(dir, commits, path);
  }
});

test('C06 still fires: a test changed inside the merge itself', (t) => {
  for (const path of [OWN, OTHER]) {
    const { main, dir, commits } = strictPair(t);
    closeOther(main);
    git(dir, 'stash', '-q');
    git(dir, 'merge', '-q', '--no-ff', '--no-commit', 'main');
    put(dir, { [path]: 'weaker\n' });
    git(dir, 'commit', '-q', '-m', 'merge main');
    git(dir, 'stash', 'pop', '-q');
    refused(dir, commits, path);
  }
});

test('C06 still fires: a side branch that belongs to no closed slice, whatever slice its commit names', (t) => {
  for (const subject of ['chore: tidy', 'red(SL-001): more tests']) {
    const { main, dir, commits } = strictPair(t);
    closeOther(main);
    commit(main, subject, { [OTHER]: 'weaker\n' });
    bringMain(dir);
    refused(dir, commits, OTHER);
  }
});

test('C06 still fires: a slice still open is not an audit', (t) => {
  const { main, dir, commits } = strictPair(t);
  start(main, 'SL-001');
  commit(main, 'red(SL-001): tests', { [SHARED]: 'weaker\n' });
  git(dir, 'merge', '-q', '--autostash', '--no-edit', 'main');
  refused(dir, commits, SHARED);
});

test('C06 still fires: the tests the person approved for this slice stay locked, even when another closed slice changed them', (t) => {
  const { main, dir, commits } = strictPair(t, { [SHARED]: 'shared, and two\n' });
  closeOther(main, { [SHARED]: 'weaker\n' });
  git(dir, 'merge', '-q', '--autostash', '--no-edit', '-X', 'theirs', 'main');
  assert.equal(readFileSync(join(dir, SHARED), 'utf8'), 'weaker\n');
  refused(dir, commits, SHARED);
});

/** SL-001 with a merge that leaves the shared test unlike both its parents, before the person approves its tests or after. */
function closeSettled(main, { after = false } = {}) {
  start(main, 'SL-001');
  const base = git(main, 'rev-parse', 'HEAD');
  const commits = [{ sha: commit(main, 'red(SL-001): tests', { [SHARED]: 'one\n' }), kind: 'red' }];
  const settle = () => {
    git(main, 'stash', '-q');
    git(main, 'switch', '-q', '-c', 'side', base);
    commits.push({ sha: commit(main, 'red(SL-001): more tests', { [SHARED]: 'more\n' }), kind: 'red' });
    git(main, 'switch', '-q', 'main');
    try {
      git(main, 'merge', '-q', 'side');
    } catch {
      // the conflict it is about
    }
    commit(main, 'merge the side', { [SHARED]: 'one and more\n' });
    git(main, 'stash', 'pop', '-q');
  };
  if (!after) settle();
  approveRed(main, 'owner');
  commits.push({ sha: commit(main, 'green(SL-001): code', { 'backend/src/one.ts': 'one\n' }), kind: 'green' });
  finish(main, 'SL-001', audit(commits));
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'chore(SL-001): close slice');
  if (after) {
    // what a chat did by hand after the close: no approval has seen it
    git(main, 'switch', '-q', '-c', 'side', base);
    commit(main, 'chore: tidy', { 'notes.md': 'x\n' });
    git(main, 'switch', '-q', 'main');
    git(main, 'merge', '-q', '--no-ff', '--no-commit', 'side');
    commit(main, 'merge the side', { [SHARED]: 'weaker\n' });
  }
}

test('a merge that another strict slice settled before the person approved its tests is that slice\'s, and holds nobody else up', (t) => {
  const { main, dir, commits } = strictPair(t);
  closeSettled(main);
  bringMain(dir);
  assert.equal(close(dir, commits).slice, 'SL-002');
});

test('C06 still fires: a merge settled after the approval of the other slice', (t) => {
  const { main, dir, commits } = strictPair(t);
  closeSettled(main, { after: true });
  bringMain(dir);
  refused(dir, commits, SHARED);
});

test('C06 still fires: a merge from before the other slice began is not that slice\'s', (t) => {
  const { main, dir, commits } = strictPair(t);
  git(main, 'switch', '-q', '-c', 'side');
  commit(main, 'chore: tidy', { 'notes.md': 'x\n' });
  git(main, 'switch', '-q', 'main');
  git(main, 'merge', '-q', '--no-ff', '--no-commit', 'side');
  commit(main, 'merge the side', { [SHARED]: 'weaker\n' });
  closeOther(main, { [OTHER]: 'one\n', [SHARED]: 'weaker, and one\n' });
  bringMain(dir);
  refused(dir, commits, SHARED);
});
