import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { approve, approveSlice, start, stop } from '../src/lifecycle.mjs';
import { sessionContext } from '../src/session.mjs';
import { slicesElsewhere } from '../src/worktrees.mjs';
import { CLI, EXAMPLE, repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-02: two chats, each in a worktree of its own, built the same slice.

const setStatus = (dir, id, status) => {
  const path = join(dir, loadProject(dir).slices.find((s) => s.data.id === id).file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/^status: .*$/m, `status: ${status}`));
};
/** The example with SL-002 waiting for nothing, so that two slices (SL-001 and SL-002) can go side by side. */
function project(t) {
  const r = repo(t);
  const path = join(r.dir, loadProject(r.dir).slices.find((s) => s.data.id === 'SL-002').file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/^depends_on: .*\n/m, ''));
  r.commit('docs(plan): SL-002 on its own', {});
  return r;
}
function worktree(t, r, name) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, name);
  r.git('worktree', 'add', '-q', '-b', name, dir);
  return dir;
}
const next = (dir, ...flags) => {
  const p = spawnSync('node', [CLI, 'next', dir, ...flags], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
};

test('a slice in progress in another worktree is not started, and the refusal names the folder', (t) => {
  const r = project(t);
  const tree = worktree(t, r, 'second');
  start(r.dir, 'SL-001');
  assert.throws(() => start(tree, 'SL-001'), (e) => e.message.includes('SL-001 is already in progress in') && e.message.includes(realpathSync(r.dir)) && !/git worktree remove/.test(e.message) && /ppc stop SL-001/.test(e.message), 'git does not remove the main folder');
  assert.equal(loadProject(tree).slices.find((s) => s.data.id === 'SL-001').data.status, 'ready', 'nothing changed');
  // and the other way round: the worktree's slice is seen from the main folder
  approveSlice(tree, 'SL-002', 'owner');
  start(tree, 'SL-002');
  assert.equal(slicesElsewhere(r.dir).get('SL-002').folder, tree);
  approveSlice(r.dir, 'SL-002', 'owner');
  stop(r.dir, 'SL-001'); // what the refusal advises frees the slice
  assert.ok(!slicesElsewhere(tree).has('SL-001'));
  assert.throws(() => start(r.dir, 'SL-002'), (e) => e.message.includes(`git worktree remove ${tree}`));
});

test('a slice closed in another worktree is not built again', (t) => {
  const r = project(t);
  const tree = worktree(t, r, 'behind');
  setStatus(r.dir, 'SL-001', 'done');
  assert.throws(() => start(tree, 'SL-001'), /SL-001 is already closed in .*bring that branch in/s);
});

test('next offers the slice that is free, and says what is open elsewhere', (t) => {
  const r = project(t);
  const tree = worktree(t, r, 'second');
  start(r.dir, 'SL-001');
  const text = next(tree);
  assert.match(text, /^Nothing is approved to start\. SL-002 /);
  assert.ok(text.includes(`In another worktree:\n  SL-001 is in progress in ${realpathSync(r.dir)}`), text);
  const json = JSON.parse(next(tree, '--json'));
  assert.equal(json.decision.id, 'SL-002');
  assert.deepEqual(json.elsewhere, [{ slice: 'SL-001', status: 'in_progress', folder: realpathSync(r.dir) }]);
  assert.match(sessionContext(tree), /SL-001 is in progress in/, 'the session start says it too');
  // `ppc approve` with no id takes the same one, and does not guess between it and the one that is taken
  setStatus(tree, 'SL-001', 'planned');
  assert.equal(approve(tree, undefined, { by: 'owner' }).slice, 'SL-002');
});

test('when everything that could start is in other worktrees, next says so', (t) => {
  const r = repo(t);
  const tree = worktree(t, r, 'second');
  start(r.dir, 'SL-001');
  assert.match(next(tree), /^Nothing can start here: SL-001 is in progress or closed in another worktree/);
});

test('one worktree, or others with nothing open: next and start are as they were', (t) => {
  const r = project(t);
  const [text, json] = [next(r.dir), next(r.dir, '--json')];
  assert.ok(!('elsewhere' in JSON.parse(json)));
  const tree = worktree(t, r, 'idle');
  assert.equal(next(r.dir), text);
  assert.equal(next(r.dir, '--json'), json);
  // a folder deleted without telling git, and a slice both have closed, say nothing either
  rmSync(tree, { recursive: true });
  assert.equal(next(r.dir), text);
  assert.deepEqual(start(r.dir, 'SL-001'), { slice: 'SL-001', phase: 'red' });
});

test('a slice closed here too is not listed', (t) => {
  const r = project(t);
  setStatus(r.dir, 'SL-001', 'done');
  r.commit('chore(SL-001): close slice', {});
  worktree(t, r, 'second');
  assert.doesNotMatch(next(r.dir), /In another worktree/);
});

test('a project in a folder of its repository is found in the other worktree', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-sub-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const main = join(base, 'main');
  cpSync(EXAMPLE, join(main, 'apps/web'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: main });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'base');
  git('worktree', 'add', '-q', '-b', 'second', join(base, 'second'));
  start(join(main, 'apps/web'), 'SL-001');
  assert.throws(() => start(join(base, 'second/apps/web'), 'SL-001'), /already in progress in .*main\/apps\/web/);
});

test('outside git there are no other worktrees', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-nogit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(slicesElsewhere(dir).size, 0);
});
