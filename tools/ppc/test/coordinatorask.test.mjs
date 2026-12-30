import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/load.mjs';
import { automatic, done } from './automatic.mjs';
import { git, ppc } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-32: the coordinator, with a stand-in for `claude` (test/fake/claude). No real chat is launched here.

test('a chat that ends with a question, or with something that is not understood, never counts as finished', (t) => {
  const p = automatic(t, { 'SL-003': ['question'], 'SL-004': ['garbage'] });
  p.run();
  p.yes('SL-003', 'SL-004');
  const r = p.settle();
  assert.deepEqual(r.joined, []);
  const held = Object.fromEntries(r.held.map((h) => [h.slice, h]));
  assert.match(held['SL-003'].why, /Which colour do you want\?/);
  assert.match(held['SL-003'].open, /^cd ".*app-SL-003" && claude --resume [\w-]{36}$/);
  assert.match(held['SL-004'].why, /not understood|died/);
  assert.equal(p.launches('SL-003').length, 1);
});

test('what a chat asks the person reaches the one inbox, and it goes on after the answer', (t) => {
  const p = automatic(t, { 'SL-003': ['asks', 'after'] });
  p.run();
  p.yes('SL-003');
  let r = p.run();
  if (r.status === 'waiting') r = p.run();
  assert.match(ppc(p.dir, 'inbox', '--all').stdout, /backend/);
  p.yes('SL-003');
  assert.ok(loadProject(p.folder('SL-003')).slices.find((s) => s.data.id === 'SL-003').data.components.includes('backend'));
  assert.deepEqual(p.run().joined, ['SL-003']);
});

test('the debt a slice leaves is decided before it is joined, and goes in with it', (t) => {
  const p = automatic(t, { 'SL-003': ['debt'] });
  p.run();
  p.yes('SL-003');
  const r = p.run();
  assert.equal(r.status, 'decide');
  assert.deepEqual(r.joined, []);
  p.yes('DEBT-FE-901');
  assert.deepEqual(p.run().joined, ['SL-003']);
  assert.equal(git(p.dir, 'status', '--porcelain', '--', '.sddpp/debt.yaml'), '');
  assert.equal(loadProject(p.dir).debt.flatMap((d) => d.data.entries).find((e) => e.id === 'DEBT-FE-901').status, 'open');
});

test('--leave is only for what nothing on disk says, and a no lets the chat be tried again', (t) => {
  const p = automatic(t, { 'SL-003': ['asks', 'resume'] });
  assert.notEqual(ppc(p.dir, 'ask', 'SL-006', '--leave').status, 0);
  p.run();
  p.yes('SL-003');
  p.settle();
  p.run('--retry', 'SL-003');
  assert.doesNotMatch(ppc(p.dir, 'inbox', '--all').stdout, /backend/);
  assert.equal(p.launches('SL-003').length, 2);
  assert.ok(done(p, 'SL-003'));
});

test('an exception to the size budget is the person\'s, and their yes closes the slice in its own folder', (t) => {
  const p = automatic(t, { 'SL-004': ['exceeds'] });
  p.run();
  p.yes('SL-004');
  p.settle();
  assert.equal(done(p, 'SL-004'), false);
  assert.match(ppc(p.dir, 'inbox', '--all').stdout, /size budget/);
  p.yes('SL-004');
  assert.deepEqual(p.settle().joined, ['SL-004']);
  assert.match(git(p.dir, 'grep', '-l', 'a table that a tool wrote', 'main'), /SL-004/);
});

test('a chat that ends with an error, or with the report of another chat, is not taken for one that did its work', (t) => {
  const p = automatic(t, { 'SL-003': ['error'], 'SL-004': ['foreign'] });
  p.run();
  p.yes('SL-003', 'SL-004');
  const held = Object.fromEntries(p.settle().held.map((h) => [h.slice, h.why]));
  assert.match(held['SL-003'], /ended with an error: the service is down/);
  assert.match(held['SL-004'], /died twice: its report was not understood/);
  assert.equal(p.launches('SL-003').length, 1);
});

// PAR-34, seen with real chats: a chat that had built a part ended with its question, and another was launched that could only ask it again.
test('a chat that built a part and ends with a question goes to the person at once, with the question in what they read', (t) => {
  const p = automatic(t, { 'SL-003': ['halfway'] });
  p.run();
  p.yes('SL-003');
  const [held] = p.settle().held;
  assert.equal(p.launches('SL-003').length, 1);
  assert.match(held.why, /^its chat ended with a question: Half of it is built\./);
  assert.match(held.why, /How many decimals do you want\?$/);
  assert.ok(held.why.length < 700);
});
