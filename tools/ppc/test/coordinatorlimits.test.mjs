import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI } from './helpers.mjs';
import { automatic, until } from './automatic.mjs';
import { git, ppc } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-32: the coordinator, with a stand-in for `claude` (test/fake/claude). No real chat is launched here.

test('it refuses in the other paces, without a cost, inside one of its chats, and twice at once', async (t) => {
  const p = automatic(t, { 'SL-003': ['hang'], 'SL-004': ['hang'] });
  const file = join(p.dir, '.sddpp/parallel.yaml');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('automatic', 'assisted'));
  assert.match(p.run().err, /automatic/);
  writeFileSync(file, text.replace('cost: 10\n', ''));
  assert.match(p.run().err, /ppc ask cost/);
  writeFileSync(file, text);
  assert.match(spawnSync('node', [CLI, 'parallel', 'run'], { cwd: p.dir, encoding: 'utf8', env: { ...p.env, PP_CHAT: 'x' } }).stderr, /launched by/);
  p.run();
  p.yes('SL-003', 'SL-004');
  const one = spawn('node', [CLI, 'parallel', 'run'], { cwd: p.dir, env: p.env, stdio: 'ignore' });
  assert.ok(await until(() => p.log().length === 2));
  assert.match(p.run().err, /already/);
  assert.equal(p.stop().status, 0);
  assert.ok(await until(() => one.exitCode !== null));
});

test('never more than three chats at once, and as many as the person said', async (t) => {
  for (const [settings, most] of [['chats: 1\ncost: 10\n', 1], ['chats: 3\ncost: 10\n', 3]]) {
    const p = automatic(t, { 'SL-003': ['hang'], 'SL-004': ['hang'], 'SL-006': ['hang'] }, { settings });
    p.run();
    p.yes(...['SL-003', 'SL-004', 'SL-006'].slice(0, most));
    spawn('node', [CLI, 'parallel', 'run'], { cwd: p.dir, env: p.env, stdio: 'ignore' });
    assert.ok(await until(() => p.log().length === most));
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(p.log().length, most);
    p.stop();
  }
  const p = automatic(t);
  assert.notEqual(ppc(p.dir, 'pace', '--chats', '4').status, 0);
  assert.notEqual(ppc(p.dir, 'pace', '--cost', '0').status, 0);
});

test('the limits of cost and of chats stop the launches, and raising the cost lets it go on', (t) => {
  const p = automatic(t, { 'SL-003': ['dear', 'work'] }, { settings: 'chats: 1\ncost: 5\n' });
  p.run();
  p.yes('SL-003');
  const r = p.run();
  assert.equal(p.log().length, 1);
  assert.equal(r.spent.usd, 6);
  assert.match(r.held[0].why, /cost/);
  assert.match(p.run('--retry', 'SL-003').limit, /5/);
  assert.equal(p.log().length, 1);
  assert.equal(ppc(p.dir, 'pace', '--cost', '20', '--by', 'Owner').status, 0);
  assert.deepEqual(p.run().joined, ['SL-003']);
  const q = automatic(t, {}, { settings: 'chats: 2\ncost: 10\nsessions: 1\n' });
  q.run();
  q.yes('SL-003', 'SL-004');
  assert.match(q.run().limit, /1 chat/);
  assert.equal(q.log().length, 1);
});

test('what is left of the cost is used by one chat when it is not enough for two', (t) => {
  const p = automatic(t, {}, { settings: 'chats: 2\ncost: 0.8\n' });
  p.run();
  p.yes('SL-003', 'SL-004');
  const r = p.settle();
  assert.deepEqual(r.joined, ['SL-003']);
  assert.equal(r.status, 'waiting');
  assert.match(r.limit, /0\.5 USD spent of the 0\.8/);
  assert.equal(p.log().length, 1);
  assert.equal(p.log()[0].args[p.log()[0].args.indexOf('--max-budget-usd') + 1], '0.8');
});

test('without Claude Code on the machine it says so, and counts no chat', (t) => {
  const p = automatic(t);
  const bin = join(p.base, 'bin');
  mkdirSync(bin);
  for (const name of ['node', 'git', 'sh', 'ps']) symlinkSync(spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim(), join(bin, name));
  const r = spawnSync(join(bin, 'node'), [CLI, 'parallel', 'run'], { cwd: p.dir, encoding: 'utf8', env: { ...p.env, PATH: bin } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /`claude` is not/);
});

test('a chat it launched cannot push to a server, nor make folders, join or launch', (t) => {
  const p = automatic(t, { 'SL-003': ['push'] });
  git(p.dir, 'remote', 'add', 'origin', 'https://example.invalid/app.git');
  p.run();
  p.yes('SL-003');
  const { why } = p.settle().held.find((h) => h.slice === 'SL-003');
  assert.match(why, /pp-no-push/);
  assert.equal(why.match(/launched by/g).length, 3, why);
});

test('folders the person made themselves do not raise how many chats work at once', async (t) => {
  const p = automatic(t, { 'SL-003': ['hang'], 'SL-004': ['hang'] }, { settings: 'chats: 1\ncost: 10\n' });
  assert.equal(ppc(p.dir, 'parallel', 'start', 'SL-003', 'SL-004').status, 0);
  p.yes('SL-003', 'SL-004');
  spawn('node', [CLI, 'parallel', 'run'], { cwd: p.dir, env: p.env, stdio: 'ignore' });
  assert.ok(await until(() => p.log().length === 1));
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(p.log().length, 1);
  p.stop();
});
