import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { automatic, done } from './automatic.mjs';
import { errors, git, ppc, project } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-32: the coordinator, with a stand-in for `claude` (test/fake/claude). No real chat is launched here.

test('two slices from the plan to the main branch: the person only approves them', (t) => {
  const p = automatic(t);
  const first = p.run();
  assert.equal(first.status, 'decide', first.err);
  assert.equal(first.decisions, 2);
  assert.equal(p.log().length, 0, 'nothing is launched before the person approves');
  p.yes('SL-003', 'SL-004');
  const second = p.settle();
  assert.deepEqual(second.joined.sort(), ['SL-003', 'SL-004']);
  assert.ok(done(p, 'SL-003') && done(p, 'SL-004'));
  assert.deepEqual(errors(p.dir), []);
  assert.equal(existsSync(p.folder('SL-003')), false);
  assert.equal(second.spent.usd, 1);
  assert.equal(second.spent.estimated, false);
  assert.equal(git(p.dir, 'remote'), '');
  const [call] = p.launches('SL-003');
  assert.equal(call.cwd, p.folder('SL-003'));
  const arg = (name) => call.args[call.args.indexOf(name) + 1];
  assert.equal(arg('-p'), '/pp');
  assert.equal(arg('--max-budget-usd'), '5');
  assert.equal(arg('--permission-mode'), 'auto');
  assert.match(call.args.join(' '), /--disallowedTools Bash\(git push\) Bash\(git push \*\) Bash\(gh \*\)/);
  assert.doesNotMatch(call.args.join(' '), /bypass|dangerously/);
  assert.deepEqual(call.claude, [], 'nothing of the chat it was launched from reaches it');
});

test('it goes on by itself: a slice that waited for another starts after it is joined', (t) => {
  const p = automatic(t);
  p.run();
  p.yes('SL-003', 'SL-004');
  const r = p.run();
  assert.equal(r.status, 'decide');
  assert.ok(r.decisions >= 1);
  assert.ok(['SL-005', 'SL-006', 'SL-007', 'SL-008'].some((id) => existsSync(p.folder(id))), 'the next ones have their folders and wait for the yes');
  assert.equal(p.settle().status, 'waiting');
  assert.equal(p.run().status, 'waiting', 'what the person already saw does not wake them again');
});

test('strict slices, and a slice somebody else is building, are left to the person', (t) => {
  const strict = automatic(t, {}, { mode: 'strict' });
  const r = strict.run();
  assert.equal(r.status, 'waiting');
  assert.match(r.held.map((h) => h.why).join(' '), /strict/);
  const own = automatic(t, {}, { mode: 'strict' });
  assert.equal(ppc(own.dir, 'parallel', 'start', 'SL-003').status, 0);
  own.yes('SL-003');
  assert.match(own.settle().held.find((h) => h.slice === 'SL-003').why, /strict/);
  assert.equal(own.log().length, 0, 'not even in a folder that is there and approved');
  const p = automatic(t);
  p.run();
  p.yes('SL-003', 'SL-004');
  assert.equal(ppc(p.folder('SL-003'), 'start', 'SL-003').status, 0);
  const s = p.settle();
  assert.match(s.held.find((h) => h.slice === 'SL-003').why, /did not launch/);
  assert.equal(p.launches('SL-003').length, 0);
  assert.deepEqual(s.joined, ['SL-004']);
});

test('the folder of a slice offers that slice and no other', (t) => {
  const p = project(t);
  assert.match(JSON.parse(ppc(p.folder('SL-003'), 'next', '--json').stdout).command, /SL-003/);
  assert.equal(ppc(p.folder('SL-003'), 'approve', 'SL-003', '--by', 'Owner').status, 0);
  assert.equal(JSON.parse(ppc(p.folder('SL-003'), 'next', '--json').stdout).command, 'ppc start SL-003');
});

test('nothing in the coordinator pushes, talks to GitHub, removes a chat or approves', () => {
  const text = ['coordinator', 'join', 'parallel', 'chats'].map((f) => readFileSync(fileURLToPath(new URL(`../src/${f}.mjs`, import.meta.url)), 'utf8')).join('\n').replace(/^const FORBIDDEN = .*$/m, '');
  assert.doesNotMatch(text, /\['push'|'gh'|claude rm|approveSlice|approveRed|approveDebt|decideChange|bypassPermissions|'--force'/);
});

test('/pp is told to use it only in the automatic pace, in the main folder, with nothing being built there', (t) => {
  const p = automatic(t);
  const run = (dir = p.dir) => JSON.parse(ppc(dir, 'next', '--json').stdout).parallel?.run;
  assert.equal(run(), 'ppc parallel run --json');
  assert.match(ppc(p.dir, 'next').stdout, /ppc parallel run/);
  p.run();
  assert.equal(run(p.folder('SL-003')), undefined);
  const file = join(p.dir, '.sddpp/parallel.yaml');
  const text = readFileSync(file, 'utf8');
  for (const pace of ['assisted', 'manual']) {
    writeFileSync(file, text.replace('automatic', pace));
    assert.equal(run(), undefined);
    assert.doesNotMatch(ppc(p.dir, 'next').stdout, /parallel run/);
  }
  writeFileSync(file, text);
  assert.equal(ppc(p.dir, 'approve', 'SL-006', '--by', 'Owner').status, 0);
  assert.equal(ppc(p.dir, 'start', 'SL-006').status, 0);
  assert.equal(run(), undefined);
});
