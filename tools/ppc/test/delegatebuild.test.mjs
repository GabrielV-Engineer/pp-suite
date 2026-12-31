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

// ── building ────────────────────────────────────────────────────
test('it starts each slice without a question, signs who handed it over, and stops when two wait', (t) => {
  const p = free(t);
  p.hand();
  assert.equal(p.next().command, 'ppc start SL-003');
  assert.match(p.next().delegated.line, /0 of 3 done · I stop when 2 wait for you to look/);
  p.build('SL-003');
  assert.equal(p.slice('SL-003').approved_by, 'Owner');
  assert.equal(p.slice('SL-003').approved_under, 'DEL-001');
  assert.equal(p.next().command, 'ppc start SL-004');
  assert.match(p.next().delegated.line, /1 of 3 done · 1 waits for you to look/);
  p.build('SL-004');
  const stopped = p.next();
  assert.equal(stopped.kind, 'decision');
  assert.equal(stopped.command, 'ppc ask delegate');
  p.no(/2 wait for the person to look/, 'start', 'SL-006');
  assert.deepEqual(errors(p.dir), []);
});

test('the stop says what to look at, and going on needs the ones that were shown', (t) => {
  const p = free(t);
  p.hand();
  p.build('SL-003');
  p.build('SL-004');
  const q = p.ask();
  assert.match(q.questions[0].question, /I stopped so that you can look at 2 slices/);
  assert.match(q.explain, /Mark a task as completed[\s\S]*Try it yourself/);
  assert.deepEqual(q.questions[0].options.map((o) => o.label.split(' — ')[0]), ['I looked, go on', 'Something is wrong', 'Stop']);
  p.no(/SL-004/, 'delegate', '--go-on', 'SL-003', '--by', 'Owner');
  p.ok(...command(labels(q)[0]));
  assert.equal(p.slice('SL-003').glanced_by, 'Test');
  assert.equal(p.next().command, 'ppc start SL-006');
});

test('skipping a look frees no place', (t) => {
  const p = free(t);
  p.hand(ALL, 1);
  p.build('SL-003');
  p.ok('glance', 'SL-003', '--skip', '--by', 'Owner');
  p.no(/wait/, 'start', 'SL-004');
});

test('something wrong: nothing more starts until the person says so', (t) => {
  const p = free(t);
  p.hand(ALL, 0);
  p.build('SL-003');
  p.ok('delegate', '--hold');
  p.no(/something is wrong/, 'start', 'SL-004');
  assert.equal(p.next().command, 'ppc ask delegate');
  p.ok(...command(labels(p.ask())[0]));
  assert.equal(p.next().command, 'ppc start SL-004');
});

test('stopping gives nothing more, and the slice under way goes on', (t) => {
  const p = free(t);
  p.hand();
  p.ok('start', 'SL-003');
  p.ok('delegate', '--off');
  assert.equal(p.slice('SL-003').status, 'in_progress');
  assert.equal(p.next().delegated, undefined);
  p.no(/only a ready slice/, 'start', 'SL-004');
  p.ok('stop', 'SL-003');
  assert.equal(p.slice('SL-003').status, 'planned', 'its approval went with the list');
  assert.equal(p.slice('SL-003').approved_by, undefined);
  p.no(/only a ready slice/, 'start', 'SL-003');
  assert.equal(p.next().decision.type, 'slice');
});

test('it ends by itself: all closed, or its date', (t) => {
  const p = free(t);
  p.hand(ALL, 0);
  for (const id of ALL) p.build(id);
  const { delegated } = p.next();
  assert.equal(delegated.state, 'ended');
  assert.match(delegated.line, /The 3 slices are built\. 3 wait for you to look\. Nothing was deployed/);
  assert.match(p.ok('delegate'), /you are asked before each slice again/);
  const q = free(t);
  q.hand();
  writeFileSync(join(q.dir, FILE), readFileSync(join(q.dir, FILE), 'utf8').replace(/until: .*/, 'until: 2026-01-01'));
  q.no(/only a ready slice/, 'start', 'SL-003');
  assert.equal(q.next().decision.type, 'slice');
});

test('one at a time', (t) => {
  const p = free(t);
  p.hand(['SL-003', 'SL-004']);
  p.no(/already/, 'delegate', 'SL-006', 'SL-004', '--no-stop', '--by', 'Owner');
});

