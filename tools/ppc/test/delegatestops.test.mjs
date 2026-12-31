import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { finish } from '../src/lifecycle.mjs';
import { validateModel } from '../src/validate.mjs';
import { git, errors, ppc, put } from './joinproject.mjs';
import { ALL, FILE, free } from './delegateproject.mjs';

// docs/autonomy-plan.md, AUT-01: a person hands over a closed list of slices, and `ppc` starts them without asking before each one.

const labels = (q) => q.questions[0].options.map((o) => o.label);
const command = (label) => label.split(' — ').at(-1).split(' ').slice(1);

// ── what it does not cover ──────────────────────────────────────
test('a slice whose text changed is asked again, and the others go on', (t) => {
  const p = free(t);
  p.hand();
  p.edit('SL-003', /^## Behavior$/m, '## Behavior\n\nAnd it deletes every task.');
  p.no(/changed after/, 'start', 'SL-003');
  assert.equal(p.next().command, 'ppc start SL-004');
  assert.match(p.next().delegated.left_out[0].why, /changed after/);
  assert.match(JSON.parse(p.ok('ask', 'SL-003')).questions[0].question, /It was in your list, but its text changed after/);
});

test('a slice planned before a design change is asked, since nobody said that it still fits', (t) => {
  const p = free(t);
  p.hand();
  const design = join(p.dir, '.architect/blueprint.yaml');
  writeFileSync(design, readFileSync(design, 'utf8').replace(/^revision: 1$/m, 'revision: 2'));
  p.no(/still fits/, 'start', 'SL-003');
});

test('a high-risk slice is always asked, since the person chooses its cycle', (t) => {
  const p = free(t);
  p.edit('SL-003', /^status: planned$/m, 'status: planned\nrisk: { of: [money], reason: A card charged twice }');
  assert.match(p.ask(...ALL).explain, /Not these:[\s\S]*SL-003[^\n]*high risk/);
  p.no(/high risk/, 'delegate', ...ALL, '--no-stop', '--by', 'Owner');
});

test('debt that matters where a slice works is asked with it', (t) => {
  const p = free(t);
  p.hand();
  const debt = join(p.dir, '.sddpp/debt.yaml');
  writeFileSync(debt, `${readFileSync(debt, 'utf8').trimEnd()}
  - id: DEBT-FE-009
    component: frontend
    title: The list blocks the page while it loads
    description: Found while the list was built, and it gets worse with every slice on it.
    kind: performance
    origin: { type: slice, ref: SL-003 }
    created: 2026-12-31
    proposed_by: ai
    cost_of_delay: { level: high, rationale: Every slice on the list makes it slower to fix. }
    trigger: Before the next slice on the list.
    status: open
    approved_by: Owner
`);
  p.no(/DEBT-FE-009/, 'start', 'SL-003');
  assert.equal(p.next().command, 'ppc start SL-004');
});

test('a close that leaves something serious stops it, whatever the person chose', (t) => {
  const p = free(t, { files: { 'package.json': '{"name":"app","dependencies":{}}\n' } });
  p.hand(ALL, 0);
  p.build('SL-004', { 'src/SL-004.ts': 'a\n', 'tests/SL-004.test.ts': 'a\n', 'package.json': '{"name":"app","dependencies":{"left-pad":"1.0.0"}}\n' });
  assert.deepEqual(p.slice('SL-004').audit.look_first, ['it changed the dependencies (package.json)']);
  p.no(/dependencies/, 'start', 'SL-003');
  assert.match(p.ask().questions[0].question, /dependencies/);
  p.ok(...command(labels(p.ask())[0]));
  assert.equal(p.next().command, 'ppc start SL-003');
});

test('failing tests that a person let pass stop it too', (t) => {
  const p = free(t, { suite: 'exit 3' });
  p.hand(ALL, 0);
  p.ok('start', 'SL-004');
  put(p.dir, { 'src/a.ts': 'a\n', 'tests/a.test.ts': 'a\n' });
  git(p.dir, 'add', 'src/a.ts', 'tests/a.test.ts');
  git(p.dir, 'commit', '-qm', 'build(SL-004): code');
  const file = join(p.dir, '.sddpp/debt.yaml');
  writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}
  - id: DEBT-BE-009
    component: backend
    title: One test fails
    description: The test of another part fails since before this slice began.
    kind: test
    origin: { type: slice, ref: SL-004 }
    created: 2026-12-31
    proposed_by: ai
    cost_of_delay: { level: low, rationale: It fails in one place only. }
    trigger: The next slice there.
    status: proposed
`);
  finish(p.dir, 'SL-004', { commits: [{ sha: git(p.dir, 'rev-parse', 'HEAD'), kind: 'build' }], tests_added: 1, decisions: [], debt_created: ['DEBT-BE-009'], deviations: [], suite_override_reason: 'Not caused by this slice' }, { by: 'Owner' });
  assert.deepEqual(p.slice('SL-004').audit.look_first, ['its tests fail']);
});

test('a slice closed without a list says nothing new in its audit', (t) => {
  const p = free(t, { files: { 'package.json': '{"name":"app"}\n' } });
  p.ok('approve', 'SL-004', '--by', 'Owner');
  p.build('SL-004', { 'src/SL-004.ts': 'a\n', 'tests/SL-004.test.ts': 'a\n', 'package.json': '{"name":"app","dependencies":{"left-pad":"1.0.0"}}\n' });
  assert.equal(p.slice('SL-004').audit.look_first, undefined);
  assert.equal(p.slice('SL-004').approved_under, undefined);
});

test('a strict slice starts, and its tests still wait for the person', (t) => {
  const p = free(t, { mode: 'strict' });
  assert.match(p.ask().explain, /you still approve the tests/);
  p.hand();
  p.ok('start', 'SL-003');
  put(p.dir, { 'tests/a.test.ts': 'a\n' });
  git(p.dir, 'add', 'tests');
  git(p.dir, 'commit', '-qm', 'red(SL-003): tests');
  assert.equal(p.next().decision.type, 'red');
  put(p.dir, { '.sddpp/audit-input.json': '{}' });
  p.no(/red phase/, 'finish', 'SL-003', '--audit', '.sddpp/audit-input.json');
});

