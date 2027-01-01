import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { askFor, renderDecision } from '../src/decisions.mjs';
import { LifecycleError, approve, finish, mutate, start } from '../src/lifecycle.mjs';
import { validateModel } from '../src/validate.mjs';
import { lines, repo } from './helpers.mjs';

// A slice whose fault costs more than the rest (ROADMAP.md, rows 15 and 16): the plan says it and why, the person approves it with the slice,
// strict is recommended there, and mutation testing is offered before it closes.

const RISK = 'risk: { of: [money, permissions], reason: "a charge made twice cannot be told from a real one" }';
const sliceFile = (r) => loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').file;
const own = (r) => loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').data;
const read = (r, f) => readFileSync(join(r.dir, f), 'utf8');

/** The example's first slice, planned, with that risk; the project's cycle is light unless `strict`. */
function planned(t, { risk = RISK, strict = false } = {}) {
  const r = repo(t);
  const file = sliceFile(r);
  const text = read(r, file).replace(/^status: .*$/m, `status: planned${risk ? `\n${risk}` : ''}`).replace(/^approved_by: .*\n/m, '');
  r.commit('plan', { [file]: text, '.architect/blueprint.yaml': read(r, '.architect/blueprint.yaml').replace('budgets:', `default_mode: ${strict ? 'strict' : 'light'}\nbudgets:`) });
  return r;
}
const labels = (q) => q.questions[0].options.map((o) => o.label);
const command = (label) => label.split(' — ')[1];

test('contract: a risk says of what, from a short list, and why', (t) => {
  assert.deepEqual(validateModel(loadProject(planned(t).dir)).filter((f) => f.severity === 'error'), []);
  for (const bad of ['risk: { of: [money] }', 'risk: { of: [], reason: "long enough reason" }', 'risk: { of: [bugs], reason: "long enough reason" }', 'risk: high']) {
    assert.ok(validateModel(loadProject(planned(t, { risk: bad }).dir)).some((f) => f.severity === 'error'), bad);
  }
});

test('the card of the slice says the risk and why, before it is approved', (t) => {
  const r = planned(t);
  assert.match(renderDecision(loadProject(r.dir), 'SL-001'), /High risk:\s+money, permissions: a charge made twice/);
});

test('ask: with the light cycle by default, strict is the first way to approve it, in the same question', (t) => {
  const r = planned(t);
  const q = askFor(loadProject(r.dir), 'SL-001');
  assert.equal(q.questions.length, 1);
  assert.match(q.questions[0].question, /high risk.*a charge made twice/is);
  assert.match(labels(q)[0], /strict.*recommended/i);
  assert.equal(command(labels(q)[0]), 'ppc approve SL-001 --mode strict');
  assert.equal(command(labels(q)[1]), 'ppc approve SL-001 --mode light');
  approve(r.dir, 'SL-001', { by: 'Ana', mode: 'strict' });
  assert.equal(own(r).mode, 'strict');
  r.git('commit', '-q', '-am', 'approve');
  assert.equal(start(r.dir, 'SL-001').phase, 'red');
});

test('ask: with no risk, or when the project is strict already, the question is the one it was', (t) => {
  for (const r of [planned(t, { risk: '' }), planned(t, { strict: true })]) {
    assert.equal(command(labels(askFor(loadProject(r.dir), 'SL-001'))[0]), 'ppc approve SL-001');
  }
});

test('approve --mode: only a slice to start, and only light or strict', (t) => {
  const r = planned(t);
  assert.throws(() => approve(r.dir, 'SL-001', { by: 'Ana', mode: 'fast' }), LifecycleError);
  assert.throws(() => approve(r.dir, 'DEBT-FE-001', { by: 'Ana', mode: 'strict' }), /--mode/);
  approve(r.dir, 'SL-001', { by: 'Ana', mode: 'light' });
  assert.throws(() => approve(r.dir, 'SL-001', { by: 'Ana', mode: 'strict' }), /ready/);
});

/** That slice being built in the light cycle, with one JavaScript file and Stryker in the project. */
function building(t, { risk = RISK, stryker = true, file = 'src/charge.js' } = {}) {
  const r = planned(t, { risk });
  approve(r.dir, 'SL-001', { by: 'Ana', mode: 'light' });
  if (stryker) r.write({ 'node_modules/@stryker-mutator/core/package.json': '{}', 'package.json': JSON.stringify({ devDependencies: { '@stryker-mutator/core': '9.0.0' } }) });
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'approve');
  start(r.dir, 'SL-001');
  r.git('commit', '-q', '-am', 'start');
  const sha = r.commit('build(SL-001): charge', { [file]: lines(5), 'tests/charge.test.js': lines(3) });
  return { ...r, audit: { commits: [{ sha, kind: 'build' }], tests_added: 1 } };
}
const REPORT = { files: { 'src/charge.js': { mutants: [{ status: 'Killed' }, { status: 'Survived', mutatorName: 'X', replacement: 'y', location: { start: { line: 2 } } }] } } };

test('ask --mutation: one question with the reason, how much it is and how long, and it never blocks', (t) => {
  const r = building(t);
  const q = () => askFor(loadProject(r.dir), 'SL-001', { mutation: true });
  assert.match(q().questions[0].question, /a charge made twice.*1 file.*not run here yet/is);
  assert.equal(command(labels(q())[0]), 'ppc mutation --slice SL-001');
  assert.match(labels(q())[1], /close without it/i);
  mutate(r.dir, { slice: 'SL-001' }, () => REPORT);
  assert.match(q().questions[0].question, /last time.*1 file/is);
});

test('ask --mutation: says why when it cannot be offered', (t) => {
  const ask = (r) => () => askFor(loadProject(r.dir), 'SL-001', { mutation: true });
  assert.throws(ask(building(t, { stryker: false })), /Stryker/);
  assert.throws(ask(building(t, { file: 'src/charge.py' })), /Cosmic Ray/);
  assert.throws(ask(building(t, { file: 'src/charge.lua' })), /no committed file in a language ppc can measure \(JavaScript, TypeScript, .*Ruby\)/);
  assert.equal(askFor(loadProject(planned(t).dir), 'SL-001', { mutation: true }), null, 'nothing is built yet');
});

test('a run before the close goes into the audit, unless something changed after it', (t) => {
  const r = building(t);
  assert.equal(mutate(r.dir, { slice: 'SL-001' }, () => REPORT).score, 0.5);
  finish(r.dir, 'SL-001', r.audit);
  assert.equal(own(r).audit.mutation_score, 0.5);
  const other = building(t);
  mutate(other.dir, { slice: 'SL-001' }, () => REPORT);
  const sha = other.commit('build(SL-001): more', { 'tests/charge.test.js': lines(9) });
  const done = finish(other.dir, 'SL-001', { ...other.audit, commits: [...other.audit.commits, { sha, kind: 'build' }] });
  assert.equal(own(other).audit.mutation_score, null);
  assert.match(done.mutation, /not run/);
});

test('a refactor slice has no light or strict cycle: it is approved as it is, and its run is recorded too', (t) => {
  const r = repo(t);
  const { file } = loadProject(r.dir).slices.find((s) => s.data.id === 'SL-008');
  const text = read(r, file).replace(/^status: .*$/m, `status: planned\n${RISK}`).replace(/^(approved_by|depends_on): .*\n/gm, '');
  r.commit('plan', { [file]: text, '.architect/blueprint.yaml': read(r, '.architect/blueprint.yaml').replace('budgets:', 'default_mode: light\nbudgets:') });
  assert.equal(command(labels(askFor(loadProject(r.dir), 'SL-008'))[0]), 'ppc approve SL-008');
  assert.throws(() => approve(r.dir, 'SL-008', { by: 'Ana', mode: 'strict' }), /no light or strict/);
  approve(r.dir, 'SL-008', { by: 'Ana' });
  r.git('commit', '-q', '-am', 'approve');
  start(r.dir, 'SL-008');
  r.git('commit', '-q', '-am', 'start');
  const sha = r.commit('refactor(SL-008): charge', { 'src/charge.js': lines(5) });
  mutate(r.dir, { slice: 'SL-008' }, () => REPORT);
  finish(r.dir, 'SL-008', { commits: [{ sha, kind: 'refactor' }], tests_added: 0 });
  assert.equal(loadProject(r.dir).slices.find((s) => s.data.id === 'SL-008').data.audit.mutation_score, 0.5);
});

test('the close of a slice with no risk says nothing about mutation', (t) => {
  const r = building(t, { risk: '' });
  assert.equal(finish(r.dir, 'SL-001', r.audit).mutation, undefined);
});
