import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { MAX_PER_REVIEW, PART_SIZE, maturityOverview, maturityReport, maturityWorksheet, proposeMaturityDebt, recordMaturity } from '../src/maturity.mjs';
import { repo } from './helpers.mjs';

// The example's backend owns src/** and needs production (lite project, justified by the security target QA-004); the database owns
// src/db.ts, by its more specific pattern. Bounded reads are n/a for the backend: no performance target justifies it.
const ROUTES = [
  "import { db } from './db.ts';", //  1
  'export function find(req, res) {', //  2
  '  const status = req.query.status;', //  3
  "  if (!['open', 'done'].includes(status)) return res.status(400).end();", //  4
  "  res.json(db.prepare(`SELECT id FROM tasks WHERE status = '${status}'`).all());", //  5
  '}', //  6
].join('\n') + '\n';
const DB = "import { DatabaseSync } from 'node:sqlite';\nexport const db = new DatabaseSync('tasks.db');\n";

function project(t, options) {
  const r = repo(t, options);
  r.commit('code', { 'src/routes.ts': ROUTES, 'src/db.ts': DB, 'src/tool.go': 'package main\n', 'public/app.js': "document.title = 'Tasks';\n" });
  return r;
}
const pass = (c, line, quote) => ({ id: c.id, verdict: 'pass', evidence: { file: c.file, line, quote } });
const fail = (c, kind, problem) => ({ id: c.id, verdict: 'fail', finding: { problem, fix: 'bind it as a parameter', cost_of_skipping: 'a crafted status reads every task', kind } });
const clean = (dir) => validateModel(loadProject(dir)).filter((f) => f.severity === 'error');

test('the report before anything is graded: files by owner, candidates counted, nothing claimed', (t) => {
  const { dir } = project(t);
  const r = maturityReport(dir, 'backend');
  assert.equal(r.needed.level, 'production');
  assert.deepEqual(r.files.map((f) => [f.file, f.status]), [['src/routes.ts', 'not graded'], ['src/tool.go', 'not graded']], 'src/db.ts belongs to the database; Go has detectors too');
  assert.equal(r.rollup.graded, 0);
  assert.equal(r.recorded, null);
  const db = maturityReport(dir, 'database');
  assert.deepEqual(db.files.map((f) => [f.file, f.status, f.level]), [['src/db.ts', 'not graded', null]], 'never reviewed: nothing is claimed, not even for a file with no candidates');
  assert.throws(() => maturityReport(dir, 'payments'), /payments is not a component/);
});

test('after a review, a file with no candidates is graded by its size and history alone, and the report says how many', (t) => {
  const { dir, commit } = project(t);
  commit('a helper', { 'src/util.ts': 'export const twice = (n: number) => n * 2;\n' });
  const [input, failing, sql] = maturityWorksheet(dir, 'backend').candidates;
  recordMaturity(dir, 'backend', { answers: [pass(input, 4, 'includes(status)'), pass(failing, 5, 'res.json(db.prepare('), pass(sql, 4, 'includes(status)')] });
  const r = maturityReport(dir, 'backend');
  assert.deepEqual(r.files.map((f) => [f.file, f.status, f.level]), [['src/routes.ts', 'graded', 'hardened'], ['src/tool.go', 'graded', 'hardened'], ['src/util.ts', 'graded', 'hardened']]);
  assert.equal(r.rollup.without_candidates, 2);
});

test('a file in another language goes through the same review: Go is asked about, recorded and graded', (t) => {
  const { dir, commit } = project(t);
  commit('a command', { 'src/cli.go': ['package main', '', 'func main() {', '\tname := os.Args[1]', '\tif !valid.MatchString(name) {', '\t\tos.Exit(2)', '\t}', '}', ''].join('\n') });
  const asked = maturityWorksheet(dir, 'backend').candidates;
  const go = asked.find((c) => c.file === 'src/cli.go');
  assert.deepEqual([go.criterion, go.line], ['M-IN', 4]);
  assert.match(go.snippet, /^ {3}4\| \tname := os\.Args\[1\]$/m);
  assert.equal(maturityReport(dir, 'backend').files.find((f) => f.file === 'src/cli.go').status, 'not graded');
  const rest = asked.filter((c) => c !== go).map((c) => pass(c, 4, 'includes(status)'));
  recordMaturity(dir, 'backend', { answers: [...rest, pass(go, 5, 'if !valid.MatchString(name) {')] });
  const f = maturityReport(dir, 'backend').files.find((x) => x.file === 'src/cli.go');
  assert.deepEqual([f.status, f.level, f.items[0].verdict], ['graded', 'hardened', 'pass']);
  recordMaturity(dir, 'backend', { answers: [pass(go, 5, '// checked above')] });
  assert.equal(maturityReport(dir, 'backend').files.find((x) => x.file === 'src/cli.go').items[0].rejected, 'not found', 'a quote that is not code does not hold');
});

test('a language with no profile of its own is read by the generic one, and its comments are not evidence', (t) => {
  const { dir, commit } = project(t);
  commit('a job', { 'src/jobs.lua': ['local rows = db:execute("SELECT id FROM jobs WHERE owner = \'" .. owner .. "\'")', '-- bound as a parameter', ''].join('\n') });
  const r = maturityReport(dir, 'backend');
  assert.deepEqual(r.files.map((f) => [f.file, f.profile]), [['src/jobs.lua', 'generic'], ['src/routes.ts', 'js'], ['src/tool.go', 'go']]);
  assert.deepEqual(r.rollup.profiles, { js: 1, go: 1, generic: 1 });
  const asked = maturityWorksheet(dir, 'backend').candidates;
  const sql = asked.find((c) => c.file === 'src/jobs.lua' && c.criterion === 'M-SQL');
  assert.equal(sql.line, 1);
  const rest = asked.filter((c) => c !== sql).map((c) => pass(c, 4, 'includes(status)'));
  const out = recordMaturity(dir, 'backend', { answers: [...rest, pass(sql, 2, 'bound as a parameter')] });
  assert.deepEqual(out.rejected.map((x) => x.why), ['a comment, not code'], 'a Lua comment is a claim, not evidence');
});

test('the worksheet comes in parts of PART_SIZE, and one review asks at most MAX_PER_REVIEW candidates', (t) => {
  assert.equal(PART_SIZE, 60);
  assert.equal(MAX_PER_REVIEW, 300);
  const { dir, commit } = project(t);
  const inputs = (n) => Array.from({ length: n }, (_, i) => `export const a${i} = (req) => req.body.a${i};`).join('\n') + '\n';
  commit('many inputs', { 'src/many.ts': inputs(127) });
  const one = maturityWorksheet(dir, 'backend');
  assert.deepEqual([one.total, one.asked, one.part, one.parts, one.left_for_later, one.candidates.length], [130, 130, 1, 3, 0, 60]);
  const all = [1, 2, 3].flatMap((part) => maturityWorksheet(dir, 'backend', { part }).candidates.map((c) => c.id));
  assert.equal(new Set(all).size, 130, 'the parts do not overlap and together hold every candidate');
  assert.equal(maturityWorksheet(dir, 'backend', { part: 3 }).candidates.length, 10);
  assert.throws(() => maturityWorksheet(dir, 'backend', { part: 4 }), /part 4 of 3/);
  assert.throws(() => maturityWorksheet(dir, 'backend', { part: 0 }), /part 0 of 3/);

  commit('more inputs', { 'src/many.ts': inputs(400) });
  const capped = maturityWorksheet(dir, 'backend');
  assert.deepEqual([capped.total, capped.asked, capped.parts, capped.left_for_later], [403, 300, 5, 103], 'the rest waits for the next review');
  const first = [1, 2, 3, 4, 5].flatMap((part) => maturityWorksheet(dir, 'backend', { part }).candidates);
  recordMaturity(dir, 'backend', { answers: first.map((c) => pass(c, c.line, `req.body.a${c.line - 1}`)) });
  const next = maturityWorksheet(dir, 'backend');
  assert.deepEqual([next.total, next.asked, next.parts, next.left_for_later], [103, 103, 2, 0], 'the next review asks what the first left');
});

test('the worksheet asks only what is not answered, with the code around each candidate and the questions', (t) => {
  const { dir } = project(t);
  const w = maturityWorksheet(dir, 'backend');
  assert.deepEqual(w.candidates.map((c) => [c.criterion, c.line]), [['M-IN', 3], ['M-FAIL', 5], ['M-SQL', 5]], 'M-BOUND on line 5 is n/a by rule');
  assert.match(w.candidates[0].snippet, /^ {3}3\| {3}const status = req\.query\.status;$/m);
  assert.deepEqual(w.questions.map((q) => q.id).sort(), ['M-FAIL', 'M-IN', 'M-SQL']);
  assert.match(w.instructions, /comments are claims/i);
  assert.ok(w.questions.find((q) => q.id === 'M-FAIL').guide, 'the guide the spike showed is needed goes with the question');
});

test('record: all or nothing, then the level is computed from the answers and the evidence checked again', (t) => {
  const { dir } = project(t);
  const [input, failing, sql] = maturityWorksheet(dir, 'backend').candidates;
  assert.throws(() => recordMaturity(dir, 'backend', { answers: [{ ...pass(input, 4, 'includes(status)'), id: 'M-IN:src/routes.ts:000000' }] }), /not a candidate/);
  assert.throws(() => recordMaturity(dir, 'backend', { answers: [{ id: input.id, verdict: 'pass' }] }), /evidence/);
  assert.throws(() => recordMaturity(dir, 'backend', { answers: [{ id: sql.id, verdict: 'fail', finding: { problem: 'x' } }] }), /finding/);
  assert.ok(!existsSync(join(dir, '.sddpp/maturity/backend.yaml')), 'nothing was written');

  const out = recordMaturity(dir, 'backend', { model: 'claude-sonnet-5-5', answers: [
    pass(input, 4, "if (!['open', 'done'].includes(status)) return res.status(400).end();"),
    pass(failing, 5, 'res.json(db.prepare('),
    fail(sql, 'security', 'the status is joined into the SQL text'),
  ] }, { today: '2026-12-13' });
  assert.equal(out.recorded, 3);
  const stored = parse(readFileSync(join(dir, '.sddpp/maturity/backend.yaml'), 'utf8'));
  assert.equal(stored.component, 'backend');
  assert.equal(stored.graded_on, '2026-12-13');
  assert.ok(!('level' in stored));
  assert.deepEqual(clean(dir), []);
  const r = maturityReport(dir, 'backend');
  const routes = r.files.find((f) => f.file === 'src/routes.ts');
  assert.equal(routes.level, 'prototype', 'SQL built from text is below mvp');
  assert.equal(r.rollup.at_needed, 1, 'only src/tool.go, which has no candidates');
  assert.deepEqual(r.rollup.dimensions, { security: 1 });
  assert.equal(maturityWorksheet(dir, 'backend').candidates.length, 0, 'nothing left to ask');
});

test('a change asks again only about the code that changed; what no longer exists is dropped at the next record', (t) => {
  const { dir, commit } = project(t);
  const [input, failing, sql] = maturityWorksheet(dir, 'backend').candidates;
  recordMaturity(dir, 'backend', { answers: [pass(input, 4, 'includes(status)'), pass(failing, 5, 'res.json(db.prepare('), fail(sql, 'security', 'the status is joined into the SQL text')] });
  commit('fix the query', { 'src/routes.ts': `// the list of tasks\n${ROUTES.replace("WHERE status = '${status}'`).all()", "WHERE status = ?`).all(status)")}` });
  assert.equal(maturityReport(dir, 'backend').files[0].status, 'not graded', 'the changed line is a new candidate');
  const again = maturityWorksheet(dir, 'backend').candidates;
  assert.deepEqual(again.map((c) => [c.criterion, c.line]), [['M-FAIL', 6]], 'the moved line keeps its answer; the SQL is no longer a candidate');
  const out = recordMaturity(dir, 'backend', { answers: [pass(again[0], 6, 'res.json(db.prepare(')] });
  assert.equal(out.dropped, 2, 'the old M-FAIL and M-SQL answers are gone');
  const r = maturityReport(dir, 'backend');
  assert.equal(r.files[0].level, 'hardened');
  assert.equal(r.rollup.at_needed, 2);
});

for (const inside of ['', 'web']) test(`history: the slice that last changed a file must have changed tests for production, and recorded a mutation score for hardened${inside && ' (a project in a folder of its repository)'}`, (t) => {
  const { dir, commit } = project(t, { inside });
  const [input, failing, sql] = maturityWorksheet(dir, 'backend').candidates;
  recordMaturity(dir, 'backend', { answers: [pass(input, 4, 'includes(status)'), pass(failing, 5, 'res.json(db.prepare('), pass(sql, 4, 'includes(status)')] });
  assert.deepEqual(maturityReport(dir, 'backend').files[0].checks, { size: { lines: 6, ok: true }, tests: null, mutation: null });
  const sha = commit('touch', { 'src/routes.ts': `${ROUTES}export const x = 1;\n` });
  const slice = join(dir, '.sddpp/slices/SL-001-deployable-skeleton.md');
  const text = readFileSync(slice, 'utf8');
  writeFileSync(slice, text.replace(/^status: .*$/m, 'status: done').replace(/\n---\n/, `\naudit:\n  commits: [{ sha: ${sha}, kind: build }]\n  production_lines: 1\n  test_lines: 0\n  tests_added: 0\n  mutation_score: null\n  decisions: []\n  debt_created: []\n  deviations: []\n---\n`));
  const f = maturityReport(dir, 'backend').files[0];
  assert.deepEqual(f.checks.tests, false);
  assert.equal(f.level, 'mvp');
});

test('propose debt: one entry per kind of finding in the component, proposed, with the findings in it; never twice', (t) => {
  const { dir } = project(t);
  const [input, failing, sql] = maturityWorksheet(dir, 'backend').candidates;
  recordMaturity(dir, 'backend', { answers: [fail(input, 'security', 'the status is used before it is checked'), fail(failing, 'reliability', 'a database error answers nothing'), fail(sql, 'security', 'the status is joined into the SQL text')] });
  const ids = proposeMaturityDebt(dir, 'backend', { today: '2026-12-13' });
  assert.equal(ids.length, 2);
  const entries = parse(readFileSync(join(dir, '.sddpp/debt.yaml'), 'utf8')).entries.filter((e) => ids.includes(e.id));
  assert.deepEqual(entries.map((e) => e.kind).sort(), ['reliability', 'security']);
  for (const e of entries) {
    assert.equal(e.status, 'proposed');
    assert.equal(e.proposed_by, 'ai');
    assert.deepEqual(e.origin, { type: 'maturity', ref: 'backend' });
  }
  assert.match(entries.find((e) => e.kind === 'security').description, /src\/routes\.ts:5.*joined into the SQL text/s);
  assert.deepEqual(clean(dir), []);
  assert.deepEqual(proposeMaturityDebt(dir, 'backend', { today: '2026-12-13' }), [], 'an open entry of that kind already holds them');
});

test('the overview: one line of facts per component', (t) => {
  const { dir } = project(t);
  const o = maturityOverview(dir);
  assert.deepEqual(o.map((c) => [c.component, c.needed, c.graded, c.files, c.unclassified]), [
    ['frontend', 'production', 0, 1, 0], ['backend', 'production', 0, 2, 3], ['database', 'production', 0, 1, 0],
  ], 'the example adopted the security standard, so even its lite frontend needs production; nothing is graded before a review');
});

test('the slice card has a Maturity row for its components once the project grades any, and none before', async (t) => {
  const { renderDecision } = await import('../src/decisions.mjs');
  const { dir } = project(t);
  assert.doesNotMatch(renderDecision(loadProject(dir), 'SL-002'), /Maturity/, 'a project that does not grade its code hears nothing');
  const [input, failing, sql] = maturityWorksheet(dir, 'backend').candidates;
  recordMaturity(dir, 'backend', { answers: [pass(input, 4, 'includes(status)'), pass(failing, 5, 'res.json(db.prepare('), fail(sql, 'security', 'the status is joined into the SQL text')] });
  const card = renderDecision(loadProject(dir), 'SL-002');
  assert.match(card, /^ {2}Maturity: *\n {6}- frontend: needed production · not graded\n/m, 'in the order the slice lists its components');
  assert.match(card, /^ {6}- backend: needed production · 1 of 2 files there · weakest src\/routes\.ts \(prototype\) · /m);
  assert.match(card, /^ {6}- database: needed production · not graded$/m);
  assert.match(card, /^ {6}- backend: .*· 1 of 2 files read by detectors not measured \(go\)$/m, 'the card says when the level rests on detectors not measured');
  assert.match(card, /Code this slice adds must pass the production checklist .*existing fails are not this slice's work unless it pays their debt/s);
});

test('ppc next names the components not graded yet, once the project grades any, without reading the code', async (t) => {
  const { nextSteps, renderNext } = await import('../src/next.mjs');
  const { dir } = project(t);
  const quiet = nextSteps(loadProject(dir), []);
  assert.ok(!quiet.waiting.some((a) => a.command.startsWith('/pp-maturity')), 'a project that does not grade its code hears nothing');
  const [input, failing, sql] = maturityWorksheet(dir, 'backend').candidates;
  recordMaturity(dir, 'backend', { answers: [pass(input, 4, 'includes(status)'), pass(failing, 5, 'res.json(db.prepare('), pass(sql, 4, 'includes(status)')] });
  const next = nextSteps(loadProject(dir), []);
  const item = next.waiting.find((a) => a.command.startsWith('/pp-maturity'));
  assert.equal(item.who, 'agent');
  assert.equal(item.command, '/pp-maturity frontend');
  assert.match(item.what, /2 components are not graded yet \(frontend, database\).*it holds nothing up/);
  assert.match(renderNext(next), /\/pp-maturity frontend/);
});
