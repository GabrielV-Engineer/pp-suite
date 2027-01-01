import test from 'node:test';
import assert from 'node:assert/strict';
import { applyChanges, parseChanges, previewChanges, readSettings } from '../src/settings.mjs';
import { ALL, free } from './delegateproject.mjs';

// docs/settings-plan.md, SET-07: a list handed over in the settings panel, and its pause when a limit of use is reached.

const where = { home: '', env: {} };
const now = (p) => readSettings(p.dir, where);
const auto = (p, ids = ALL, stop_after = 2) => ({ slices: now(p).auto.slices.filter((s) => ids.includes(s.id)).map(({ id, text }) => ({ id, text })), stop_after });
const give = (p, changes) => applyChanges(p.dir, parseChanges(JSON.stringify(changes)), { by: 'Owner', seen: now(p).seen, ...where });

test('pause: nothing more starts, it is said why, and the person goes on', (t) => {
  const p = free(t);
  p.hand();
  p.ok('delegate', '--pause');
  p.no(/limit of use/, 'start', 'SL-003');
  const stopped = JSON.parse(p.ok('delegate', '--json'));
  assert.equal(stopped.state, 'stopped');
  assert.match(stopped.why, /limit of use/);
  const question = p.ask().questions[0];
  assert.match(question.question, /limit of use .*Go on/);
  p.ok('delegate', '--go-on', '--by', 'Owner');
  assert.equal(p.file().lists[0].paused_on, undefined);
  p.ok('start', 'SL-003');
});

test('pause: the slice under way is finished', (t) => {
  const p = free(t);
  p.hand();
  p.ok('start', 'SL-003');
  p.ok('delegate', '--pause');
  assert.equal(JSON.parse(p.ok('delegate', '--json')).state, 'building');
  p.no(/one thing at a time/, 'delegate', '--pause', '--off');
});

test('pause: without a list there is nothing to pause', (t) => free(t).no(/nothing is being built/, 'delegate', '--pause'));

test('panel: the slices that can go are read, and the others say why not', (t) => {
  const p = free(t);
  const { auto: a } = now(p);
  assert.equal(a.cannot, null);
  assert.deepEqual(a.proposed, ALL);
  assert.deepEqual(a.slices.filter((s) => !s.why).map((s) => s.id), ALL);
  assert.ok(a.slices.some((s) => s.why));
});

test('panel: Auto is handed over with the other settings, in one save', (t) => {
  const p = free(t);
  const asked = parseChanges(JSON.stringify({ set: { chats: '3' }, auto: auto(p) }));
  assert.equal(previewChanges(p.dir, asked, where).auto.slices.length, 3);
  give(p, { set: { chats: '3' }, auto: auto(p) });
  const [list] = p.file().lists;
  assert.deepEqual([list.slices.map((s) => s.id), list.stop_after, list.decided_by], [ALL, 2, 'Owner']);
  assert.equal(now(p).leads.value, 'auto');
  assert.match(now(p).auto.cannot, /under way/);
  p.ok('start', 'SL-003');
});

test('panel: Auto alone is a change, and without a pause it goes to the end', (t) => {
  const p = free(t);
  give(p, { auto: auto(p, ALL, null) });
  assert.equal(p.file().lists[0].stop_after, undefined);
});

test('panel: a slice that changed after it was read is not handed over, and nothing else is saved', (t) => {
  const p = free(t);
  const a = auto(p);
  p.edit('SL-004', /^## Behavior$/m, '## Behavior\n\nAnd it deletes every task.');
  assert.throws(() => give(p, { set: { chats: '3' }, auto: a }), (e) => e.code === 'STALE');
  assert.equal(now(p).settings.find((s) => s.id === 'chats').value, '2');
});

test('panel: what cannot be handed over is refused in the review', (t) => {
  const p = free(t);
  const refuse = (a, pattern) => assert.throws(() => previewChanges(p.dir, parseChanges(JSON.stringify({ auto: a })), where), pattern);
  refuse(auto(p, ['SL-003']), /from 2 to 10/);
  refuse({ slices: [{ id: 'SL-003', text: 'a' }, { id: 'SL-999', text: 'b' }], stop_after: 1 }, /unknown slice/);
  for (const bad of [{ slices: 'all' }, { slices: [] , stop_after: 0 }, { slices: [{ id: 'SL-003' }], stop_after: 1 }, 'yes']) assert.throws(() => parseChanges(JSON.stringify({ auto: bad })), /auto/);
});

test('panel: Auto and a change to the design go together when the slices still fit, and not at all when nobody said so', (t) => {
  const p = free(t);
  const before = p.git('status', '--porcelain', '-uall') + p.git('diff') + p.git('rev-parse', 'HEAD');
  const asked = { set: { 'size-limit': '320' }, auto: auto(p) };
  assert.throws(() => give(p, asked), /still fit/);
  assert.equal(p.git('status', '--porcelain', '-uall') + p.git('diff') + p.git('rev-parse', 'HEAD'), before, 'the design and the rules are as they were');
  give(p, { ...asked, reread: ALL });
  assert.match(now(p).settings.find((s) => s.id === 'size-limit').locked, /Auto/);
  p.ok('start', 'SL-003');
});
