import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { loadProject } from '../src/load.mjs';
import { RULES, validateModel } from '../src/validate.mjs';
import { EXAMPLE } from './helpers.mjs';

// `.sddpp/maturity/<component>.yaml`: the reviewer's classifications of one component's candidates (docs/maturity.md). Optional: a project
// without the folder gets no finding. The level is never stored, so nothing here can say a file is "production".

const entry = (over = {}) => ({
  criterion: 'M-IN', file: 'src/server.ts', line: 12, hash: 'a1b2c3', verdict: 'pass',
  evidence: { file: 'src/server.ts', line: 13, quote: "if (typeof title !== 'string') return badRequest(res);" }, ...over,
});
const fail = { verdict: 'fail', evidence: undefined, finding: { problem: 'the title is not checked', fix: 'check it', cost_of_skipping: 'a crafted title breaks the list', kind: 'security' } };
const file = (over = {}) => ({ component: 'backend', rubric_version: 1, graded_on: '2026-12-13', model: 'claude-sonnet-5-5', candidates: [entry()], ...over });

function project(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-maturity-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(EXAMPLE, dir, { recursive: true });
  mkdirSync(join(dir, '.sddpp/maturity'), { recursive: true });
  for (const [name, data] of Object.entries(files)) writeFileSync(join(dir, '.sddpp/maturity', name), typeof data === 'string' ? data : stringify(data));
  return loadProject(dir);
}
const run = (m) => {
  const found = validateModel(m);
  for (const f of found) assert.ok(f.rule in RULES, `rule ${f.rule} is not in RULES`);
  return found.filter((f) => String(f.file).startsWith('.sddpp/maturity/'));
};
const rules = (found) => found.map((f) => `${f.rule} ${f.severity}`);

test('load: each file under .sddpp/maturity is read, and a project without the folder has none', (t) => {
  assert.deepEqual(loadProject(EXAMPLE).maturity, []);
  const m = project(t, { 'backend.yaml': file(), 'notes.txt': 'not yaml' });
  assert.deepEqual(m.maturity.map((x) => x.file), ['.sddpp/maturity/backend.yaml']);
  assert.deepEqual(run(m), []);
  assert.deepEqual(rules(run(project(t, { 'backend.yaml': 'candidates: [' }))), ['PARSE error']);
});

test('SCHEMA: a pass or n/a carries evidence, a fail carries a finding, and no level is stored', (t) => {
  const bad = (data) => rules(run(project(t, { 'backend.yaml': data }))).includes('SCHEMA error');
  assert.ok(!bad(file({ candidates: [entry(fail)] })));
  assert.ok(!bad(file({ candidates: [entry({ verdict: 'n/a' })] })));
  assert.ok(bad(file({ candidates: [entry({ evidence: undefined })] })), 'a pass without evidence');
  assert.ok(bad(file({ candidates: [entry({ verdict: 'fail' })] })), 'a fail without a finding');
  assert.ok(bad(file({ candidates: [entry({ verdict: 'maybe' })] })), 'a verdict that does not exist');
  assert.ok(bad(file({ candidates: [entry({ ...fail, finding: { ...fail.finding, kind: 'vibes' } })] })), 'a finding kind that does not exist');
  assert.ok(bad(file({ level: 'production' })), 'the level is computed, never stored');
  assert.ok(bad(file({ candidates: [entry({ criterion: 'M-VIBES' })] })), 'a criterion that does not exist');
});

test('V01: the file names a component the design has, under its own name, with each candidate once and in that component', (t) => {
  const v01 = (files) => run(project(t, files)).filter((f) => f.rule === 'V01');
  assert.match(v01({ 'payments.yaml': file({ component: 'payments' }) })[0].message, /payments.*not a component/);
  assert.match(v01({ 'frontend.yaml': file() })[0].message, /backend.*frontend\.yaml/);
  assert.match(v01({ 'backend.yaml': file({ candidates: [entry(), entry({ line: 40 })] }) })[0].message, /twice/);
  assert.match(v01({ 'backend.yaml': file({ candidates: [entry({ file: 'public/app.js', evidence: { file: 'public/app.js', line: 13, quote: 'x' } })] }) })[0].message, /public\/app\.js.*frontend/);
  assert.match(v01({ 'backend.yaml': file({ candidates: [entry({ file: 'src/db.ts', evidence: { file: 'src/db.ts', line: 13, quote: 'x' } })] }) })[0].message, /src\/db\.ts.*database/, 'the most specific pattern owns it');
  assert.match(v01({ 'backend.yaml': file({ rubric_version: 99 }) })[0].message, /rubric version 99/);
  for (const f of v01({ 'payments.yaml': file({ component: 'payments' }) })) assert.equal(f.severity, 'error');
  assert.deepEqual(v01({ 'backend.yaml': file() }), []);
});
