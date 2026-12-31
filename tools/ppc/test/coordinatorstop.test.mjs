import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI } from './helpers.mjs';
import { FAKE, alive, automatic, until } from './automatic.mjs';
import { close, errors, git, put } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-32: the coordinator, with a stand-in for `claude` (test/fake/claude). No real chat is launched here.

const PULL = 'standards:\n  - id: git\n    decision: adopt\n    choice: branch-per-slice-pr\n    decided_by: Owner\n    decided_on: 2026-12-30\n';

test('a conflict stops that slice only, and keeps its folder', (t) => {
  const p = automatic(t, { 'SL-003': ['conflict'], 'SL-004': ['conflict'] });
  p.run();
  p.yes('SL-003', 'SL-004');
  const r = p.settle();
  assert.equal(r.joined.length, 1);
  const [stuck] = r.held;
  assert.match(stuck.why, /shared\.txt/);
  assert.ok(existsSync(stuck.folder));
  assert.deepEqual(errors(p.dir), []);
  // once it is settled there, it is joined with no other word
  spawnSync('git', ['merge', 'main'], { cwd: stuck.folder });
  put(stuck.folder, { 'shared.txt': 'both\n' });
  git(stuck.folder, 'commit', '-qam', `build(${stuck.slice}): settle`);
  assert.ok(p.run().held.every((h) => !/shared\.txt/.test(h.why)));
});

test('a chat that dies is launched again once, without the command it left running; the second time it waits for the person', (t) => {
  const p = automatic(t, { 'SL-003': ['die', 'resume'], 'SL-004': ['die'] });
  p.run();
  p.yes('SL-003', 'SL-004');
  const r = p.settle();
  assert.deepEqual(r.joined, ['SL-003']);
  assert.equal(p.launches('SL-004').length, 2);
  const stuck = r.held.find((h) => h.slice === 'SL-004');
  assert.match(stuck.why, /died/);
  assert.equal(readFileSync(join(stuck.folder, 'src/half.ts'), 'utf8'), 'half\n', 'its work is there');
  for (const l of p.log().filter((x) => x.left)) assert.equal(alive(l.left), false, 'what it left running was ended');
  assert.equal(r.spent.estimated, true);
  p.run();
  assert.equal(p.launches('SL-004').length, 2, 'not again on its own');
  p.run('--retry', 'SL-004');
  assert.ok(p.launches('SL-004').length > 2, 'when the person says so');
});

test('stopped at any moment, it ends the chats it launched, keeps the folders, and goes on later', async (t) => {
  const p = automatic(t, { 'SL-003': ['hang', 'work'], 'SL-004': ['hang', 'work'] });
  p.run();
  p.yes('SL-003', 'SL-004');
  const one = spawn('node', [CLI, 'parallel', 'run', '--json'], { cwd: p.dir, env: p.env, stdio: ['ignore', 'pipe', 'ignore'] });
  let said = '';
  one.stdout.on('data', (d) => (said += d));
  assert.ok(await until(() => p.log().length === 2));
  const other = spawn('sleep', ['60']);
  assert.equal(p.stop().status, 0);
  assert.ok(await until(() => one.exitCode !== null && said.endsWith('}\n')));
  assert.deepEqual([JSON.parse(said).status, JSON.parse(said).running], ['stopped', []]);
  assert.equal(spawnSync('pgrep', ['-f', `${FAKE}/claude.*${p.log()[0].chat}`]).status, 1);
  assert.ok(alive(other.pid));
  other.kill();
  assert.ok(existsSync(p.folder('SL-003')));
  assert.deepEqual(p.settle().joined.sort(), ['SL-003', 'SL-004']);
});

test('killed while its chats work, it finds them again and does not launch them twice', async (t) => {
  const p = automatic(t, {}, { ms: 4000 });
  p.run();
  p.yes('SL-003', 'SL-004');
  const one = spawn('node', [CLI, 'parallel', 'run'], { cwd: p.dir, env: p.env, stdio: 'ignore' });
  assert.ok(await until(() => p.log().length === 2));
  one.kill('SIGKILL');
  // as if the kill had come between launching one and noting its number
  const file = join(p.dir, '.git/sddpp/run/run.json');
  const state = JSON.parse(readFileSync(file, 'utf8'));
  delete state.chats[0].pid;
  writeFileSync(file, JSON.stringify(state));
  const r = p.settle();
  assert.deepEqual(r.joined.sort(), ['SL-003', 'SL-004'], r.err);
  assert.equal(p.log().length, 2);
  assert.equal(r.spent.usd, 1);
});

test('after a restart of the machine it goes on: a number that now belongs to another program is not one of its chats', async (t) => {
  const p = automatic(t, { 'SL-003': ['hang', 'work'], 'SL-004': ['hang', 'work'] });
  p.run();
  p.yes('SL-003', 'SL-004');
  const one = spawn('node', [CLI, 'parallel', 'run'], { cwd: p.dir, env: p.env, stdio: 'ignore' });
  assert.ok(await until(() => p.log().length === 2));
  one.kill('SIGKILL');
  const file = join(p.dir, '.git/sddpp/run/run.json');
  const state = JSON.parse(readFileSync(file, 'utf8'));
  for (const c of state.chats) process.kill(c.pid, 'SIGKILL');
  const other = spawn('sleep', ['90']);
  t.after(() => other.kill());
  for (const c of state.chats) c.pid = other.pid;
  writeFileSync(file, JSON.stringify(state));
  writeFileSync(join(p.dir, '.git/sddpp/run.lock'), `${other.pid} of-before-the-restart`);
  assert.deepEqual(p.settle().joined.sort(), ['SL-003', 'SL-004']);
  assert.ok(alive(other.pid), 'the other program was not touched');
});

test('in a project that joins by pull request, a closed slice waits for the person and its folder stays', (t) => {
  const p = automatic(t, {}, { standards: PULL });
  p.run();
  p.yes('SL-003');
  const r = p.settle();
  assert.deepEqual(r.joined, []);
  assert.match(r.held.find((h) => h.slice === 'SL-003').why, /pull request/);
  assert.ok(existsSync(p.folder('SL-003')));
});

for (const inside of ['', 'web']) test(`a chat the person has open is left alone: no second one is launched beside it, and its folder is not taken away${inside && ' (a project in a folder of its repository)'}`, (t) => {
  const p = automatic(t, {}, { inside });
  p.run();
  p.yes('SL-003', 'SL-004');
  const chat = spawn('sleep', ['120'], { argv0: 'claude', cwd: p.folder('SL-003') });
  t.after(() => chat.kill());
  let r = p.settle();
  assert.match(r.held.find((h) => h.slice === 'SL-003').why, /open in its folder/);
  assert.equal(p.launches('SL-003').length, 0);
  assert.deepEqual(r.joined, ['SL-004']);
  close(p.folder('SL-003'), 'SL-003', { 'public/a.ts': 'a\n', 'tests/a.test.ts': 'a\n' }, { approved: true });
  r = p.settle();
  assert.ok(r.joined.includes('SL-003'));
  assert.ok(existsSync(p.folder('SL-003')));
  assert.match(r.held.find((h) => h.slice === 'SL-003').why, /folder stays/);
  chat.kill('SIGKILL');
  p.settle();
  assert.equal(existsSync(p.folder('SL-003')), false);
});
