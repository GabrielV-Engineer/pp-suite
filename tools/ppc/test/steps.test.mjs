import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { STEPS, stepsFor, stepsAccount } from '../src/steps.mjs';
import { nextSteps, nextJson } from '../src/next.mjs';
import { renderDecision } from '../src/decisions.mjs';
import { start, finish } from '../src/lifecycle.mjs';
import { EXAMPLE, lines, repo } from './helpers.mjs';

// Claude Code's own commands that the model can run (/code-review, /simplify, /run) are steps of the cycle, not tools a person
// chooses among: one table says in which phase each runs and for which slices, the code-review standard turns the review rows on
// or off, and the slice card and `ppc next --json` say which apply. Decided 2026-12-11 over one tool role per command.

const base = () => loadProject(EXAMPLE);
const slice = (m, id) => m.slices.find((s) => s.data.id === id).data;
const withReview = (choice) => {
  const m = base();
  m.standards.data.standards = m.standards.data.standards.filter((x) => x.id !== 'code-review');
  if (choice) m.standards.data.standards.push({ id: 'code-review', decision: 'adopt', choice, decided_by: 'owner', decided_on: '2026-12-11' });
  return m;
};
const ids = (m, id) => stepsFor(m, slice(m, id)).map((s) => s.id);

test('STEPS: each row has an id, a phase, the command, the skill it runs and why, and the ids are unique', () => {
  for (const s of STEPS) {
    for (const key of ['id', 'phase', 'command', 'skill', 'why']) assert.ok(typeof s[key] === 'string' && s[key].length, `${s.id}: ${key}`);
    assert.ok(s.why.length > 20, s.id);
    assert.equal(typeof s.applies, 'function', s.id);
    assert.ok(s.command.startsWith(`/${s.skill}`), `${s.id}: the command runs its skill`);
  }
  assert.equal(new Set(STEPS.map((s) => s.id)).size, STEPS.length);
  assert.ok(!STEPS.some((s) => /\b(max|ultra)\b/.test(s.command)), 'the costly review levels are the person\'s to ask for');
});

test('stepsFor: the code-review standard decides the review rows, for slices that add behavior', () => {
  assert.deepEqual(ids(withReview('light'), 'SL-002'), ['code-review', 'run']);
  assert.deepEqual(ids(withReview('full'), 'SL-002'), ['simplify', 'code-review', 'run']);
  assert.deepEqual(ids(withReview('none'), 'SL-002'), ['run']);
  assert.deepEqual(ids(withReview(null), 'SL-002'), ['run'], 'undecided runs no review');
  const m = withReview('light');
  slice(m, 'SL-002').type = 'refactor';
  assert.ok(!ids(m, 'SL-002').includes('code-review'), 'a refactor keeps behavior, and its tests are locked');
  const full = withReview('full');
  slice(full, 'SL-002').type = 'refactor';
  assert.deepEqual(ids(full, 'SL-002'), ['simplify', 'run'], 'a refactor is simplified under full, not reviewed for bugs');
  slice(m, 'SL-002').type = 'spike';
  assert.deepEqual(ids(m, 'SL-002'), ['run'], 'a spike only explores');
  assert.deepEqual(ids(withReview('light'), 'SL-001'), ['code-review', 'run'], 'the skeleton adds behavior too');
});

test('stepsFor: /run opens the real app for a slice that builds screens, and not otherwise', () => {
  const m = withReview('none');
  assert.ok(ids(m, 'SL-002').includes('run'));
  delete slice(m, 'SL-002').screens;
  assert.deepEqual(ids(m, 'SL-002'), []);
});

test('stepsFor: a slice that touches a component calling a language model builds an eval for it, first, in the build phase', () => {
  const m = withReview('light');
  m.blueprint.data.components.find((c) => c.id === 'backend').calls_llm = true;
  const steps = stepsFor(m, slice(m, 'SL-002'));
  assert.deepEqual(steps.map((s) => s.id), ['llm-eval', 'code-review', 'run']);
  assert.equal(steps[0].phase, 'build');
  assert.equal(steps[0].command, '/claude-api build-eval');
  m.blueprint.data.components.find((c) => c.id === 'backend').calls_llm = false;
  assert.ok(!ids(m, 'SL-002').includes('llm-eval'));
  const spike = withReview('none');
  spike.blueprint.data.components.find((c) => c.id === 'backend').calls_llm = true;
  slice(spike, 'SL-002').type = 'spike';
  assert.ok(!ids(spike, 'SL-002').includes('llm-eval'), 'a spike only explores');
});

test('stepsFor: a slice that adds behavior to a component someone graded runs /pp-maturity changed before it closes, and none other does', () => {
  const m = withReview('none');
  delete slice(m, 'SL-002').screens;
  assert.deepEqual(ids(m, 'SL-002'), [], 'no component is graded: the step stays out, so a project that does not use it hears nothing');
  m.maturity = [{ file: '.sddpp/maturity/backend.yaml', data: { component: 'backend', rubric_version: 1, graded_on: '2026-12-13', candidates: [] } }];
  const steps = stepsFor(m, slice(m, 'SL-002'));
  assert.deepEqual(steps.map((s) => s.id), ['maturity']);
  assert.equal(steps[0].phase, 'audit');
  assert.equal(steps[0].command, '/pp-maturity changed');
  slice(m, 'SL-002').type = 'spike';
  assert.deepEqual(ids(m, 'SL-002'), [], 'a spike only explores');
  slice(m, 'SL-002').type = 'feature';
  slice(m, 'SL-002').components = ['frontend'];
  assert.deepEqual(ids(m, 'SL-002'), [], 'only the graded components count');
});

test('calls_llm is an optional yes or no on a component, and the contract says so', () => {
  const m = base();
  m.blueprint.data.components[1].calls_llm = true;
  assert.ok(!validateModel(m).some((f) => f.rule === 'SCHEMA'));
  m.blueprint.data.components[1].calls_llm = 'yes';
  assert.ok(validateModel(m).some((f) => f.rule === 'SCHEMA'));
});

test('the slice card has a Steps row with each command, its phase and why', () => {
  const card = renderDecision(withReview('light'), 'SL-002');
  assert.match(card, /Steps:?\s*\n\s+- \/code-review low \(audit\): /);
  assert.match(card, /- \/run \(audit\): /);
  const none = withReview('none');
  delete slice(none, 'SL-002').screens;
  assert.doesNotMatch(renderDecision(none, 'SL-002'), /Steps/);
});

test('ppc next --json gives the steps of the slice in progress, apart from its actions', () => {
  const m = withReview('light');
  Object.assign(slice(m, 'SL-001'), { status: 'in_progress', phase: 'build', approved_by: 'reviewer' });
  const json = nextJson(nextSteps(m, []));
  assert.deepEqual(json.steps.map((s) => s.command), stepsFor(m, slice(m, 'SL-001')).map((s) => s.command));
  assert.ok(json.steps.every((s) => s.phase && s.why));
  assert.deepEqual(nextJson(nextSteps(withReview('light'), [])).steps, [], 'nothing in progress, no steps');
});

const use = (name, sliceId = 'SL-001') => ({ at: 1_800_000_000, session_id: 'S', tool_use_id: `t_${name}`, slice: sliceId, kind: 'skill', name });

test('stepsAccount: ran when the skill is in the record of this slice, not when only others are, unknown with no record', () => {
  const m = withReview('light');
  const s = slice(m, 'SL-001');
  delete s.screens;
  assert.deepEqual(stepsAccount(m, s, [use('pp-build'), use('code-review')]), [{ id: 'code-review', command: '/code-review low', used: true }]);
  assert.deepEqual(stepsAccount(m, s, [use('pp-build')]), [{ id: 'code-review', command: '/code-review low', used: false }]);
  assert.deepEqual(stepsAccount(m, s, [use('code-review', 'SL-002')]), [{ id: 'code-review', command: '/code-review low', used: null }]);
  const none = withReview('none');
  assert.deepEqual(stepsAccount(none, slice(none, 'SL-001'), [use('pp-build')]), [{ id: 'run', command: '/run', used: false }], 'no review, the app is still opened');
});

test('finish: the audit says whether each step ran, from the record, and the project stays valid', (t) => {
  const r = repo(t);
  r.write({ '.architect/blueprint.yaml': readFileSync(join(r.dir, '.architect/blueprint.yaml'), 'utf8').replace('budgets:', 'default_mode: light\nbudgets:') });
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'light by default');
  start(r.dir, 'SL-001');
  const sha = r.commit('build(SL-001): health endpoint and its test', { 'src/health.js': lines(5), 'tests/health.test.js': lines(3) });
  writeFileSync(join(r.dir, '.sddpp/uses.jsonl'), `${JSON.stringify(use('code-review'))}\n`);
  const done = finish(r.dir, 'SL-001', { commits: [{ sha, kind: 'build' }], tests_added: 1 });
  const audit = loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').data.audit;
  assert.deepEqual(audit.steps, [{ id: 'code-review', command: '/code-review low', used: true }]);
  assert.deepEqual(done.steps, audit.steps);
  assert.deepEqual(validateModel(loadProject(r.dir)).filter((f) => f.severity === 'error'), []);
});

test('finish closes a slice whose commit adds code no component owns: C11 is a warning, and check-git shows it', (t) => {
  const r = repo(t);
  r.write({ '.architect/blueprint.yaml': readFileSync(join(r.dir, '.architect/blueprint.yaml'), 'utf8').replace('budgets:', 'default_mode: light\nbudgets:') });
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'light by default');
  start(r.dir, 'SL-001');
  const sha = r.commit('build(SL-001): health endpoint, a helper and its test', { 'src/health.js': lines(5), 'lib/clock.js': lines(2), 'tests/health.test.js': lines(3) });
  finish(r.dir, 'SL-001', { commits: [{ sha, kind: 'build' }], tests_added: 1 });
  assert.equal(loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').data.status, 'done');
});
