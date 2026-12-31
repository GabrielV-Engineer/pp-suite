import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { automatic, done } from './automatic.mjs';
import { git, ppc } from './joinproject.mjs';

// docs/autonomy-plan.md, AUT-03: a list in the automatic pace, with a stand-in for `claude`. No real chat is launched here.

const ok = (p, ...args) => {
  const r = ppc(p.dir, ...args);
  assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const commit = (p) => {
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'chore: record decisions');
};
function listed(t, plan, { stop = ['--stop-after', '2'], slices = ['SL-003', 'SL-004', 'SL-006'], settings, mode, ms } = {}) {
  const p = automatic(t, plan, { ...(settings ? { settings } : {}), ...(mode ? { mode } : {}), ...(ms ? { ms } : {}) });
  // the others wait for something, so that nothing else is offered
  const dir = join(p.dir, '.sddpp/slices');
  for (const f of readdirSync(dir)) if (/^SL-00[578]/.test(f)) writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replace(/^depends_on: .*$/m, 'depends_on: [SL-002]'));
  commit(p);
  ok(p, 'delegate', ...slices, ...stop, '--by', 'Owner');
  commit(p);
  return p;
}
const FREE = { 'SL-003': ['free'], 'SL-004': ['free'], 'SL-006': ['free'] };

test('it launches the slices of the list without asking, stops at the number, and goes on after the look', (t) => {
  const p = listed(t, FREE);
  const r = p.run();
  assert.equal(r.status, 'decide', JSON.stringify(r));
  assert.deepEqual([...r.joined].sort(), ['SL-003', 'SL-004']);
  assert.equal(p.launches('SL-006').length, 0, 'not launched only to find that it cannot start');
  const again = p.run();
  assert.equal(again.status, 'waiting');
  assert.match(again.stopped ?? '', /2 wait for the person to look/);
  const { questions } = JSON.parse(ok(p, 'ask', 'inbox', '--all'));
  const go = questions.flatMap((q) => q.options).find((o) => /--go-on/.test(o.label)).label.split(' — ')[1].split(' ').slice(1);
  ok(p, ...go);
  commit(p);
  p.settle();
  assert.ok(done(p, 'SL-006'));
  assert.equal(p.launches().length, 0);
  for (const id of Object.keys(FREE)) assert.equal(p.launches(id).length, 1, id);
});

test('without a stop it builds the whole list, and asks for nothing', (t) => {
  const p = listed(t, FREE, { stop: ['--no-stop'] });
  const r = p.run();
  assert.equal(r.status, 'finished', JSON.stringify(r));
  assert.deepEqual([...r.joined].sort(), Object.keys(FREE));
});

test('a stop of one builds them one at a time', (t) => {
  const p = listed(t, FREE, { stop: ['--stop-after', '1'] });
  assert.deepEqual(p.run().joined, ['SL-003']);
  assert.equal(p.launches('SL-004').length + p.launches('SL-006').length, 0);
});

test('folders that were made before do not get a chat when the list has no place for them', (t) => {
  const p = listed(t, FREE, { stop: ['--stop-after', '1'] });
  ok(p, 'parallel', 'start', 'SL-003', 'SL-004');
  assert.deepEqual(p.run().joined, ['SL-003']);
  assert.equal(p.launches('SL-004').length, 0);
});

test('only the slices of the list are taken while it is in force', (t) => {
  const p = listed(t, FREE, { slices: ['SL-003', 'SL-004'], stop: ['--no-stop'], settings: 'chats: 3\ncost: 10\n', ms: 1500 });
  p.run();
  const now = JSON.parse(ok(p, 'delegate', '--json'));
  assert.notEqual(now.state, 'building', 'the person was called while the list was being built');
  const r = p.settle();
  assert.deepEqual([...r.joined].sort(), ['SL-003', 'SL-004']);
  assert.equal(p.launches('SL-006').length, 0, 'it is asked, as always, once the list ended');
});

test('turned off in the middle, nothing more is launched, and what was under way is joined', (t) => {
  const p = listed(t, { ...FREE, 'SL-003': ['off'] }, { stop: ['--no-stop'], settings: 'chats: 1\ncost: 10\n' });
  const r = p.run();
  assert.deepEqual(r.joined, ['SL-003']);
  assert.equal(p.launches('SL-004').length, 0);
});

test('a strict slice starts without asking, and its tests still wait for the person', (t) => {
  const p = listed(t, { 'SL-003': ['strict'], 'SL-004': ['strict'] }, { slices: ['SL-003', 'SL-004'], stop: ['--no-stop'], mode: 'strict' });
  p.settle();
  const { questions } = JSON.parse(ok(p, 'ask', 'inbox', '--all'));
  assert.deepEqual(questions.filter((q) => /^SL-/.test(q.header)).map((q) => [q.header, /red tests/.test(q.question)]).sort(), [['SL-003', true], ['SL-004', true]]);
});

test('the explanation says how many chats and how much a run may spend', (t) => {
  const p = automatic(t, {});
  const { explain } = JSON.parse(ok(p, 'ask', 'delegate', 'SL-003', 'SL-004'));
  assert.match(explain, /2 chats at once/);
  assert.match(explain, /10 USD/);
  const next = JSON.parse(ok(listed(t, {}), 'next', '--json'));
  assert.equal(next.command, 'ppc parallel run --json');
});
