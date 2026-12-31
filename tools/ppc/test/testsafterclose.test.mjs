import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkGit } from '../src/gitcheck.mjs';
import { approveRed, approveSlice, changeTests, finish, start } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { close, git, ppc, project, put } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-38: a closed strict slice joined by hand or by a pull request. No audit has what happens after the close, so
// nobody was told when a merge settled by hand, or a loose commit, changed the tests the person had approved.

const SHARED = 'tests/shared.test.ts';
const CASES = Array.from({ length: 12 }, (_, i) => `case ${i}`);
const text = (change = {}) => `${CASES.map((line, i) => change[i] ?? line).join('\n')}\n`;
const suiteRunner = (_folder, command) => ({ suite: { command, passed: true, seconds: 0 }, failure: null });
const audit = (commits) => ({ commits, tests_added: 1, decisions: [], debt_created: [], deviations: [] });
const commit = (dir, subject, files) => {
  put(dir, files);
  git(dir, 'add', '--', ...Object.keys(files));
  git(dir, 'commit', '-qm', subject);
  return git(dir, 'rev-parse', 'HEAD');
};
const c17 = (dir) => checkGit(loadProject(dir), dir).filter((f) => f.rule === 'C17');
const found = (dir) => c17(dir).map((f) => [f.severity, /SL-\d+/.exec(f.message)[0]]);
const ERROR = [['error', 'SL-006']];
const WARNING = [['warning', 'SL-006']];

function closeLight(dir, id, files) {
  const { file } = loadProject(dir).slices.find((s) => s.data.id === id);
  writeFileSync(join(dir, file), `${git(dir, 'show', `HEAD:./${file}`).replace(/^status: /m, 'mode: light\nstatus: ')}\n`);
  git(dir, 'commit', '-qam', 'chore: light');
  close(dir, id, files);
}
function closeStrict(dir, id, tests) {
  approveSlice(dir, id, 'owner');
  start(dir, id);
  const red = commit(dir, `red(${id}): tests`, tests);
  approveRed(dir, 'owner');
  const green = commit(dir, `green(${id}): code`, { [`${id === 'SL-003' ? 'public' : 'db'}/${id}.ts`]: `${id}\n` });
  finish(dir, id, audit([{ sha: red, kind: 'red' }, { sha: green, kind: 'green' }]), { suiteRunner });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', `chore(${id}): close slice`);
}

/** SL-006, strict, closed in its folder. SL-003 closed too, in main already, with its own change to the same test file. */
function pair(t, { at = 0 } = {}) {
  const p = project(t, { ids: ['SL-003', 'SL-006'], mode: 'strict', files: { [SHARED]: text(), 'tests/base.test.ts': 'base\n' } });
  const [one, two] = ['SL-003', 'SL-006'].map(p.folder);
  closeStrict(one, 'SL-003', { [SHARED]: text({ [at]: 'first' }) });
  closeStrict(two, 'SL-006', { [SHARED]: text({ 0: 'second' }) });
  git(p.dir, 'merge', '-q', '--no-ff', 'slice/SL-003', '-m', 'merge(SL-003): one');
  return { ...p, one, two };
}
/** Merge `ref` and leave the shared test as `result`, whatever git thought of it. */
function settle(dir, ref, result, subject = 'merge') {
  try {
    git(dir, 'merge', '-q', '--no-ff', '--no-commit', ref);
  } catch {
    // the conflict it is about
  }
  put(dir, { [SHARED]: result });
  // the map is ppc's file and conflicts whenever two slices close
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', subject);
}
const joinByHand = (p) => git(p.dir, 'merge', '-q', '--no-ff', 'slice/SL-006', '-m', 'merge(SL-006): two');

test('C17: a conflict in the approved tests settled by hand after the close is an error in the slice\'s branch, and names the way out', (t) => {
  const p = pair(t);
  assert.deepEqual(found(p.two), [], 'nothing happened after the close yet');
  settle(p.two, 'main', text({ 0: 'weaker' }));
  assert.deepEqual(found(p.two), ERROR);
  const [f] = c17(p.two);
  assert.match(f.message, /tests\/shared\.test\.ts/);
  const command = /ppc (ask SL-006 --change-tests) "([^"]+)"/.exec(f.message);
  assert.equal(ppc(p.two, ...command[1].split(' '), command[2]).status, 0, 'the command it names works');
  assert.equal(ppc(p.two, 'check-git', '.').status, 1);
});

test('C17: taking one side whole is settling it by hand too: the other slice\'s tests are gone', (t) => {
  for (const kept of [{ 0: 'second' }, { 0: 'first' }]) {
    const p = pair(t);
    settle(p.two, 'main', text(kept));
    assert.deepEqual(found(p.two), ERROR, JSON.stringify(kept));
  }
});

test('C17: reopened, and approved with the merge in, it closes and nothing is reported', (t) => {
  const p = pair(t);
  settle(p.two, 'main', text({ 0: 'first and second' }));
  changeTests(p.two, 'SL-006', { reason: 'keep what each slice tests', by: 'Owner' });
  assert.deepEqual(found(p.two), []);
  const red = commit(p.two, 'red(SL-006): both', { [SHARED]: text({ 0: 'first, and second' }) });
  approveRed(p.two, 'owner');
  const old = git(p.two, 'log', '--format=%h %s').split('\n').filter((l) => / (red|green)\(SL-006\)/.test(l)).reverse();
  const listed = old.map((l) => ({ sha: l.split(' ')[0], kind: l.includes('green(') ? 'green' : 'red' }));
  assert.ok(red.startsWith(listed.at(-1).sha));
  finish(p.two, 'SL-006', audit(listed), { suiteRunner });
  git(p.two, 'add', '-A');
  git(p.two, 'commit', '-qm', 'chore(SL-006): close slice');
  assert.deepEqual(found(p.two), []);
  joinByHand(p);
  assert.deepEqual(found(p.dir), []);
});

test('C17: what git merges alone is nobody\'s decision to take: not reported, in the branch or in main', (t) => {
  const p = pair(t, { at: 11 });
  git(p.two, 'merge', '-q', '--no-ff', '-X', 'ours', 'main', '-m', 'merge main');
  assert.deepEqual(found(p.two), []);
  joinByHand(p);
  assert.deepEqual(found(p.dir), []);
});

test('C17: a merge with no conflict that was edited all the same', (t) => {
  const p = pair(t, { at: 11 });
  settle(p.two, 'main', text({ 0: 'weaker', 11: 'first' }));
  assert.deepEqual(found(p.two), ERROR);
});

test('C17: a loose commit after the close, with no merge; taking it back settles it', (t) => {
  const p = pair(t);
  commit(p.two, 'chore: tidy', { [SHARED]: text({ 0: 'weaker' }) });
  assert.deepEqual(found(p.two), ERROR);
  commit(p.two, 'chore: back', { [SHARED]: text({ 0: 'second' }) });
  assert.deepEqual(found(p.two), []);
  commit(p.two, 'docs: notes', { 'notes.md': 'x\n', 'tests/base.test.ts': 'other\n' });
  assert.deepEqual(found(p.two), [], 'only the tests the person approved for this slice');
});

test('C17: once it is in main it is a warning, so nothing else stops, until that file changes again', (t) => {
  for (const how of ['in main', 'in the branch', 'fast-forward']) {
    const p = pair(t);
    if (how === 'in main') settle(p.dir, 'slice/SL-006', text({ 0: 'weaker' }), 'merge(SL-006): two');
    else {
      settle(p.two, 'main', text({ 0: 'weaker' }));
      if (how === 'fast-forward') git(p.dir, 'merge', '-q', '--ff-only', 'slice/SL-006');
      else joinByHand(p);
    }
    // after a fast-forward the line of main goes through that merge, which changed the approved tests of SL-003 as well
    const expected = how === 'fast-forward' ? [['warning', 'SL-003'], ...WARNING] : WARNING;
    assert.deepEqual(found(p.dir), expected, how);
    assert.match(c17(p.dir)[0].message, /already in main/);
    assert.ok(found(p.two).every(([severity]) => severity === 'warning'), 'in its own branch too: it cannot be reopened now');
    assert.equal(ppc(p.dir, 'check-git', '.').status, 0, how);
    commit(p.dir, 'docs: later', { 'notes.md': 'x\n' });
    assert.deepEqual(found(p.dir), expected, `${how}, with commits after it`);
    commit(p.dir, 'chore: put it right', { [SHARED]: text({ 0: 'first and second' }) });
    assert.deepEqual(found(p.dir), [], how);
  }
});

test('C17: what CI checks out for a pull request: the branch, and the merge that is in no branch yet', (t) => {
  const p = pair(t);
  settle(p.two, 'main', text({ 0: 'weaker' }));
  git(p.base, 'clone', '-q', '--no-local', join(p.base, 'app'), 'ci');
  const ci = join(p.base, 'ci');
  git(ci, 'config', 'user.email', 't@example.com');
  git(ci, 'config', 'user.name', 'T');
  // GitHub's checkout has no local main and no origin/HEAD
  git(ci, 'remote', 'set-head', 'origin', '--delete');
  git(ci, 'switch', '-q', 'slice/SL-006');
  git(ci, 'branch', '-qD', 'main');
  assert.deepEqual(found(ci), ERROR, 'on push');
  git(ci, 'switch', '-q', '--detach', 'origin/slice/SL-006');
  git(ci, 'branch', '-qD', 'slice/SL-006');
  assert.deepEqual(found(ci), ERROR, 'GitLab checks out the commit, with no branch');
  git(ci, 'switch', '-q', '--detach', 'origin/main');
  git(ci, 'merge', '-q', '--no-ff', 'origin/slice/SL-006', '-m', 'Merge into main');
  git(ci, 'update-ref', 'refs/remotes/pull/7/merge', 'HEAD');
  assert.deepEqual(found(ci), ERROR, 'on pull_request');
  joinByHand(p);
  git(ci, 'fetch', '-q', 'origin');
  git(ci, 'switch', '-q', '--detach', 'origin/main');
  assert.deepEqual(found(ci), WARNING, 'main itself, with no branch');
  git(ci, 'switch', '-q', '-c', 'develop');
  for (const ref of ['refs/remotes/origin/main', 'refs/remotes/pull/7/merge']) git(ci, 'update-ref', '-d', ref);
  assert.deepEqual(found(ci), WARNING, 'a main branch with another name, which nothing in the clone says');
});

test('C17: another slice may change those tests afterwards, and bring main in: that is its own work', (t) => {
  const p = pair(t, { at: 11 });
  // a light slice that began before SL-006 was in main, and conflicts with it
  git(p.dir, 'worktree', 'add', '-q', '-b', 'slice/SL-004', p.folder('SL-004'), 'main');
  closeLight(p.folder('SL-004'), 'SL-004', { [SHARED]: text({ 0: 'fourth', 11: 'first' }), 'src/SL-004.ts': 'x\n' });
  joinByHand(p);
  settle(p.folder('SL-004'), 'main', text({ 0: 'second and fourth', 11: 'first' }));
  assert.deepEqual(found(p.folder('SL-004')).filter(([, id]) => id === 'SL-006'), []);
  git(p.dir, 'merge', '-q', '--no-ff', 'slice/SL-004', '-m', 'merge(SL-004): four');
  assert.deepEqual(found(p.dir).filter(([, id]) => id === 'SL-006'), []);
});

test('C17: a slice built on top of a closed one, before either is in main, answers for its own commits', (t) => {
  const p = pair(t);
  commit(p.two, 'red(SL-004): more', { [SHARED]: text({ 0: 'second', 5: 'fourth' }) });
  assert.deepEqual(found(p.two), []);
});

test('C17: with one chat in the main folder, later commits are nobody\'s business', (t) => {
  const p = project(t, { ids: null, mode: 'strict', files: { [SHARED]: text() } });
  closeStrict(p.dir, 'SL-006', { [SHARED]: text({ 0: 'second' }) });
  commit(p.dir, 'chore: tidy', { [SHARED]: text({ 0: 'tidier' }) });
  assert.deepEqual(found(p.dir), []);
  git(p.dir, 'switch', '-q', '-c', 'idea');
  commit(p.dir, 'chore: more', { [SHARED]: text({ 0: 'tidiest' }) });
  assert.deepEqual(found(p.dir), []);
});

test('ppc parallel finish asks about a merge that kept only this slice\'s side, as about any other', (t) => {
  const p = pair(t);
  settle(p.two, 'main', text({ 0: 'second' }));
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-006');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /tests\/shared\.test\.ts[\s\S]*ppc ask SL-006 --change-tests ".*" \.\.\/app-SL-006/, 'as the coordinator needs it, with the folder');
});

test('C17: a merge settled by a slice the person then approved is not held against the one joined before it', (t) => {
  const p = pair(t);
  settle(p.two, 'main', text({ 0: 'first and second' }));
  changeTests(p.two, 'SL-006', { reason: 'keep what each slice tests', by: 'Owner' });
  approveRed(p.two, 'owner');
  const old = git(p.two, 'log', '--reverse', '--format=%H %s').split('\n').filter((l) => / (red|green)\(SL-006\)/.test(l));
  finish(p.two, 'SL-006', audit(old.map((l) => ({ sha: l.split(' ')[0], kind: / red\(/.test(l) ? 'red' : 'green' }))), { suiteRunner });
  git(p.two, 'add', '-A');
  git(p.two, 'commit', '-qm', 'chore(SL-006): close slice');
  git(p.dir, 'merge', '-q', '--ff-only', 'slice/SL-006');
  assert.deepEqual(found(p.dir), []);
});

test('C17 in a project that is a folder of its repository', (t) => {
  const p = project(t, { ids: ['SL-006'], mode: 'strict', inside: 'app dir', files: { [SHARED]: text() } });
  const two = p.folder('SL-006');
  closeStrict(two, 'SL-006', { [SHARED]: text({ 0: 'second' }) });
  commit(p.dir, 'chore: main', { [SHARED]: text({ 0: 'main' }) });
  settle(two, 'main', text({ 0: 'weaker' }));
  assert.deepEqual(found(two), ERROR);
});
