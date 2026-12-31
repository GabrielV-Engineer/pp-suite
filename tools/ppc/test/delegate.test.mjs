import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { git, errors, ppc, put } from './joinproject.mjs';
import { ALL, FILE, free } from './delegateproject.mjs';

// docs/autonomy-plan.md, AUT-01: a person hands over a closed list of slices, and `ppc` starts them without asking before each one.

const labels = (q) => q.questions[0].options.map((o) => o.label);
const command = (label) => label.split(' — ').at(-1).split(' ').slice(1);

// ── silence ─────────────────────────────────────────────────────
test('without a list nothing mentions it, and nothing is written', (t) => {
  const p = free(t);
  for (const args of [['next'], ['next', '--json'], ['inbox'], ['show', 'SL-003'], ['ask', 'SL-003'], ['status']]) assert.doesNotMatch(p.ok(...args), /delegat|without asking/i, args.join(' '));
  assert.match(p.ok('delegate'), /asks you before each slice/);
  assert.deepEqual(JSON.parse(p.ok('delegate', '--json')), { state: 'off', offer: false });
  assert.equal(existsSync(join(p.dir, FILE)), false);
});

// ── the question ────────────────────────────────────────────────
test('the question explains itself: what goes unasked, what does not, and each slice by its title', (t) => {
  const p = free(t);
  const q = p.ask();
  assert.equal(q.questions.length, 1);
  const { question, options } = q.questions[0];
  assert.equal(question, 'Build these 3 slices without asking you before each one?');
  assert.deepEqual(options.map((o) => o.label.split(' — ')[0]), ['Yes, and stop after each one', 'Yes, and stop when 2 wait for you to look', 'Yes, without stopping until the end', 'No, keep asking me']);
  assert.match(options[2].description, /All 3 can be built before you look at any/);
  for (const id of ALL) {
    assert.ok(q.explain.includes(p.slice(id).title), id);
    assert.ok(options[0].label.includes(id));
  }
  for (const words of [/almost without supervision/, /Without asking you/, /Still asking you/, /Never: deploy/, /The risk/, /It ends/]) assert.match(q.explain, words);
  // the word of the command is only in the part that runs it
  assert.doesNotMatch(q.explain + question + options.map((o) => o.label.split(' — ')[0] + o.description).join(' '), /delegat|mandate|DEL-/i);
  assert.equal(existsSync(join(p.dir, FILE)), false, 'asking starts nothing');
});

test('a slice named first is where the proposal starts, and another number comes back in the question', (t) => {
  const p = free(t);
  assert.match(labels(p.ask('SL-004'))[0], /delegate SL-004 SL-003 SL-006 /);
  const q = p.ask(...ALL, '--stop-after', '3');
  assert.match(labels(q)[0], /^Yes, and stop when 3 wait for you to look — ppc delegate SL-003 SL-004 SL-006 --stop-after 3 /);
  p.no(/whole number/, 'ask', 'delegate', ...ALL, '--stop-after', '0');
  p.no(/whole number/, 'delegate', ...ALL, '--stop-after', '1.5', '--by', 'Owner');
  p.no(/how often/, 'delegate', ...ALL, '--by', 'Owner');
  p.no(/one or the other/, 'delegate', ...ALL, '--stop-after', '2', '--no-stop', '--by', 'Owner');
});

test('a slice that cannot go is said with its reason, and is not in the command', (t) => {
  const p = free(t);
  p.edit('SL-004', /^acceptance:/m, 'estimate:\n  production_lines: 900\n  basis: two criteria of 450 lines each\nacceptance:');
  const q = p.ask(...ALL);
  assert.match(q.explain, /Not these:[\s\S]*Reject empty and over-long titles[\s\S]*over the size/);
  assert.ok(labels(q).every((l) => !l.includes('SL-004')));
  p.no(/over the size/, 'delegate', ...ALL, '--no-stop', '--by', 'Owner');
  p.no(/waits for SL-002/, 'delegate', 'SL-007', 'SL-006', '--no-stop', '--by', 'Owner');
});

test('with nothing to hand over it says why for each slice that waits, also when none was named', (t) => {
  const p = free(t);
  for (const id of ['SL-004', 'SL-006']) p.edit(id, /^depends_on: \[\]$/m, 'depends_on: [SL-002]');
  p.no(/there are not two slices[\s\S]*SL-004 "Reject empty and over-long titles": it waits for SL-002/, 'ask', 'delegate');
});

test('one that waits for another of the list goes after it', (t) => {
  const p = free(t);
  p.edit('SL-006', /^depends_on: \[\]$/m, 'depends_on: [SL-004]');
  p.hand(['SL-006', 'SL-004'], 0);
  assert.deepEqual(p.file().lists[0].slices.map((s) => s.id), ['SL-004', 'SL-006']);
});

test('a text that changed after the question was asked is not handed over', (t) => {
  const p = free(t);
  const cmd = command(labels(p.ask())[1]);
  p.edit('SL-006', /^## Behavior$/m, '## Behavior\n\nAnd it deletes every task.');
  p.no(/changed since you were asked/, ...cmd);
  p.ok(...command(labels(p.ask())[1]));
  assert.equal(p.file().lists[0].stop_after, 2);
});

// ── the offer ───────────────────────────────────────────────────
test('offered only when asked for, as one more option of a question that was coming anyway', (t) => {
  const p = free(t);
  const before = JSON.parse(p.ok('ask', 'SL-003'));
  p.ok('delegate', '--offer', 'on', '--by', 'Owner');
  const after = JSON.parse(p.ok('ask', 'SL-003'));
  assert.equal(after.questions.length, 1);
  assert.equal(after.questions[0].options.length, before.questions[0].options.length + 1);
  const added = after.questions[0].options.find((o) => /without asking me/.test(o.label));
  assert.equal(added.label, 'Build this one and the next 2 without asking me each time');
  assert.match(added.description, /nothing starts yet/);
  p.ok('delegate', '--offer', 'off');
  assert.deepEqual(JSON.parse(p.ok('ask', 'SL-003')), before);
  p.hand();
  assert.equal(p.file().offer, false);
});

test('ask delegate --offer puts that preference to the person', (t) => {
  const p = free(t);
  assert.match(labels(p.ask('--offer'))[0], /ppc delegate --offer on$/);
});

// ── records ─────────────────────────────────────────────────────
test('the contract refuses a slice signed under a list that does not have it', (t) => {
  const p = free(t);
  p.hand(['SL-003', 'SL-004']);
  const found = () => validateModel(loadProject(p.dir)).filter((f) => f.rule === 'L07');
  assert.deepEqual(found(), []);
  p.edit('SL-006', /^status: planned$/m, 'status: ready\napproved_by: Owner\napproved_under: DEL-001');
  assert.match(found()[0].message, /SL-006/);
  p.edit('SL-006', 'DEL-001', 'DEL-009');
  assert.match(found()[0].message, /DEL-009/);
  p.edit('SL-006', /^status: ready\n.*\n.*\n/m, 'status: planned\n');
  p.edit('SL-003', /^status: planned$/m, 'status: ready\napproved_by: Somebody Else\napproved_under: DEL-001');
  assert.match(found()[0].message, /Owner/);
});

test('a file that cannot be read turns it off and says so', (t) => {
  const p = free(t);
  p.hand();
  writeFileSync(join(p.dir, FILE), 'lists: 3\n');
  p.no(/invalid|autonomy/, 'start', 'SL-003');
});

test('in a folder of a slice, and in the automatic pace, it is refused for now', (t) => {
  const p = free(t);
  p.ok('parallel', 'start', 'SL-003');
  const there = ppc(p.folder('SL-003'), 'delegate', 'SL-004', 'SL-006', '--no-stop', '--by', 'Owner');
  assert.match(there.stderr, /main folder/);
  const file = join(p.dir, '.sddpp/parallel.yaml');
  writeFileSync(file, readFileSync(file, 'utf8').replace('assisted', 'automatic'));
  p.no(/automatic pace/, 'delegate', 'SL-004', 'SL-006', '--no-stop', '--by', 'Owner');
});
