import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { approveRed, start, LifecycleError } from '../src/lifecycle.mjs';
import { SEAL, sealPath } from '../src/seal.mjs';
import { repo } from './helpers.mjs';

// docs/enforcement.md, R2: the guard refuses a write to the state of the work when it recognises one in the command, so a disguised write
// (python -c "open('.sddpp/active.json','w')...", a variable, a script file) got through, and `"phase": "red"` in green opened the tests
// again. `ppc` now seals the live state (active.json and the lifecycle lines of the slice in progress) in .git/sddpp/, out of the
// tracked tree, after each transition. Both `ppc` and the guard compare the state with the seal, so a change made by any other hand is seen
// however the command was written.

const GUARD = fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/scripts/python/guard.py', import.meta.url));
const SLICE = '.sddpp/slices/SL-001-deployable-skeleton.md';
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const guard = (dir, path) =>
  spawnSync('python3', ['-I', GUARD], { input: JSON.stringify({ tool_name: 'Write', cwd: dir, tool_input: { file_path: join(dir, path), content: 'x\n' } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });

/** SL-001 started and its red tests approved: the green phase, where the guard locks the tests. */
function inGreen(t) {
  const r = repo(t);
  start(r.dir, 'SL-001');
  r.commit('red(SL-001): the tests', { 'tests/health.test.js': 'test\n' });
  approveRed(r.dir, 'reviewer');
  return r;
}

test('a transition seals the state, and the guard trusts the state it seals', (t) => {
  const r = inGreen(t);
  assert.ok(existsSync(join(r.dir, SEAL)), 'ppc wrote the seal');
  const locked = guard(r.dir, 'tests/health.test.js');
  assert.equal(locked.status, 2, 'green locks the tests');
  assert.match(locked.stderr, /GREEN phase/, 'the reason is the phase, not a broken state');
  assert.equal(guard(r.dir, 'src/health.js').status, 0, 'production code stays open');
});

test('a state written by another hand does not reopen the tests, and ppc refuses to go on from it', (t) => {
  const r = inGreen(t);
  writeFileSync(join(r.dir, '.sddpp/active.json'), `${JSON.stringify({ slice: 'SL-001', phase: 'red' })}\n`);
  const verdict = guard(r.dir, 'tests/health.test.js');
  assert.equal(verdict.status, 2, 'the tests stay locked');
  assert.match(verdict.stderr, /changed outside ppc/);
  assert.throws(() => approveRed(r.dir, 'reviewer'), (e) => e instanceof LifecycleError && /changed outside ppc/.test(e.message) && /state\.seal/.test(e.message));
});

test('the mode of the slice in progress is sealed too', (t) => {
  const r = inGreen(t);
  writeFileSync(join(r.dir, SLICE), read(r.dir, SLICE).replace(/^mode: strict$/m, 'mode: light'));
  assert.match(guard(r.dir, 'tests/health.test.js').stderr, /changed outside ppc/);
});

test('without a seal (a project from before it, or a person removed it) the state is trusted as it was', (t) => {
  const r = inGreen(t);
  rmSync(join(r.dir, SEAL));
  assert.match(guard(r.dir, 'tests/health.test.js').stderr, /GREEN phase/);
});

test('the body of the slice in progress is not sealed: notes and the audit are written there', (t) => {
  const r = inGreen(t);
  writeFileSync(join(r.dir, SLICE), `${read(r.dir, SLICE)}\nA note.\n`);
  assert.match(guard(r.dir, 'tests/health.test.js').stderr, /GREEN phase/);
});

/** A git worktree of `r`, on a branch of its own: there `.git` is a file that names the real git folder. */
function worktreeOf(t, r, name, { relative = false } = {}) {
  const parent = mkdtempSync(join(tmpdir(), 'ppc-wt-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, name);
  execFileSync('git', [...(relative ? ['-c', 'worktree.useRelativePaths=true'] : []), 'worktree', 'add', '-q', '-b', `slice/${name}`, dir], { cwd: r.dir, stdio: ['ignore', 'ignore', 'ignore'] });
  return dir;
}

for (const relative of [false, true]) {
  test(`a worktree has a seal of its own (${relative ? 'relative' : 'absolute'} gitdir), and a state changed by another hand is seen there`, (t) => {
    const r = repo(t);
    const dir = worktreeOf(t, r, 'w', { relative });
    if (relative && !/^gitdir: \.\./.test(read(dir, '.git'))) return t.skip('this git does not write relative worktree paths');
    start(dir, 'SL-001');
    assert.ok(existsSync(sealPath(dir)), 'ppc wrote the seal of the worktree');
    assert.ok(!existsSync(join(r.dir, SEAL)), 'the main checkout has no slice in progress, and its seal is not touched');
    writeFileSync(join(dir, '.sddpp/active.json'), `${JSON.stringify({ slice: 'SL-001', phase: 'green' })}\n`);
    assert.match(guard(dir, 'tests/health.test.js').stderr, /changed outside ppc/);
    assert.throws(() => approveRed(dir, 'reviewer'), (e) => /changed outside ppc/.test(e.message) && e.message.includes(sealPath(dir)), 'the message names the seal to remove');
    assert.equal(guard(r.dir, 'tests/health.test.js').status, 0, 'the main checkout is not affected');
  });
}
