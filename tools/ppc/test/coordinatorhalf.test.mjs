import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI } from './helpers.mjs';
import { until } from './automatic.mjs';
import { git, ppc } from './joinproject.mjs';
import { ONE, strict } from './strictproject.mjs';

// docs/parallel-plan.md, PAR-36: strict slices in the automatic pace, with a stand-in for `claude`. No real chat is launched here.

test('without a decision of the person, four chats are still the most', (t) => {
  const p = strict(t, { 'SL-003': ['strict-loop'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  const r = p.run();
  assert.equal(r.status, 'waiting');
  assert.match(r.held[0].why, /4 chats did not close it/);
  assert.equal(p.launches('SL-003').length, 4);
});

test('a chat that dies with tests half written: another one ends them before the person is asked', (t) => {
  const p = strict(t, { 'SL-003': ['strict-half', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  assert.equal(p.run().status, 'decide');
  assert.equal(p.launches('SL-003').length, 2);
  assert.match(p.questions()[0].question, /SL-003\.more\.test\.ts/);
  assert.doesNotMatch(p.questions()[0].question, /did not finish/);
  assert.equal(readFileSync(join(p.folder('SL-003'), 'tests/SL-003.more.test.ts'), 'utf8'), 'whole\n');
  assert.deepEqual(p.drive().joined, ['SL-003']);
});

test('tests whose chat did not finish say so in the question, and the answer decides', (t) => {
  const p = strict(t, { 'SL-003': ['strict-dear', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  assert.equal(p.run().status, 'decide');
  assert.match(p.questions()[0].question, /did not finish/);
  assert.match(ppc(p.dir, 'inbox', '--all').stdout, /did not finish/);
  p.back('SL-003', 'write the tests that are missing');
  const f = p.folder('SL-003');
  git(f, 'commit', '-q', '--allow-empty', '-m', 'red(SL-003): by hand');
  assert.doesNotMatch(p.questions()[0].question, /did not finish/, 'these are not the ones of that chat');
  git(f, 'reset', '-q', '--soft', 'HEAD~1');
  assert.equal(p.run().status, 'decide', 'the cost of the other chat does not hold it: the person decided after');
  assert.doesNotMatch(p.questions()[0].question, /did not finish/);
  assert.deepEqual(p.drive().joined, ['SL-003']);
});

test('tests whose chat did not finish may be approved as they are, and the code is written', (t) => {
  const p = strict(t, { 'SL-003': ['strict-dear', 'strict'] }, { only: ['SL-003'], settings: ONE });
  assert.deepEqual(p.drive().joined, ['SL-003']);
  assert.equal(p.launches('SL-003').length, 2);
});

test('the tests of a chat that is still writing them are not offered', async (t) => {
  const p = strict(t, { 'SL-003': ['strict-slow', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  const one = spawn('node', [CLI, 'parallel', 'run'], { cwd: p.dir, env: p.env, stdio: 'ignore' });
  const written = () => existsSync(p.folder('SL-003')) && git(p.folder('SL-003'), 'log', '--format=%s').includes('red(SL-003)');
  assert.ok(await until(written));
  assert.deepEqual(p.questions(), []);
  one.kill('SIGKILL'); // whether or not the program that launched it is there
  assert.deepEqual(p.questions(), []);
  writeFileSync(`${p.env.FAKE_LOG}.go`, '');
  assert.ok(await until(() => p.questions().length === 1), 'they are, once it ends');
  assert.match(p.questions()[0].question, /more\.test\.ts/);
  assert.match(p.questions()[0].question, /did not finish/, 'and say how it ended, though nobody has noted it yet');
});
