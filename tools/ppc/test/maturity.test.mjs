import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeFile, keyOf, neededLevel, ownerOf, rollup, verifyEvidence } from '../src/maturity.mjs';

const COMPONENTS = [
  { id: 'backend', kind: 'backend', paths: ['src/**'], justified_by: ['QA-002', 'QA-004'] },
  { id: 'database', kind: 'database', paths: ['migrations/**', 'src/db.ts'], justified_by: ['QA-003'] },
  { id: 'frontend', kind: 'frontend', paths: ['public/**'], justified_by: ['QA-001'] },
];
const QAS = [
  { id: 'QA-001', attribute: 'performance' }, { id: 'QA-002', attribute: 'maintainability' },
  { id: 'QA-003', attribute: 'reliability' }, { id: 'QA-004', attribute: 'security' },
];
const blueprint = (level) => ({ project: { level }, components: COMPONENTS, quality_attributes: QAS });

test('ownerOf: the most specific pattern wins, a tie goes to the first in the design and says so', () => {
  assert.deepEqual(ownerOf('src/db.ts', COMPONENTS), { component: 'database', tie: null });
  assert.deepEqual(ownerOf('src/server.ts', COMPONENTS), { component: 'backend', tie: null });
  assert.deepEqual(ownerOf('README.md', COMPONENTS), { component: null, tie: null });
  const twins = [{ id: 'a', paths: ['lib/**'] }, { id: 'b', paths: ['lib/**'] }];
  assert.deepEqual(ownerOf('lib/x.js', twins), { component: 'a', tie: ['a', 'b'] });
});

test('neededLevel: from the project level and the quality attributes that justify the component, with the reasons', () => {
  const lite = (id, opts) => neededLevel(blueprint('lite'), id, opts);
  assert.equal(lite('frontend').level, 'mvp');
  assert.equal(lite('backend').level, 'production', 'a security quality attribute raises it');
  assert.match(lite('backend').reasons.join(' '), /QA-004/);
  assert.equal(lite('database').level, 'production', 'a reliability one too');
  assert.equal(lite('frontend', { securityAdopted: true }).level, 'production', 'and the security standard');
  assert.equal(neededLevel(blueprint('standard'), 'frontend').level, 'production');
  assert.equal(neededLevel(blueprint('full'), 'backend').level, 'hardened');
  assert.equal(neededLevel(blueprint('full'), 'frontend').level, 'production');
  // bounded reads apply only where a performance target does
  assert.deepEqual(Object.keys(lite('backend').notApplicable), ['M-BOUND']);
  assert.deepEqual(lite('frontend').notApplicable, {});
});

const FILE = [
  "export function createTask(req, res) {", // 1
  "  const title = req.body.title; // validated upstream, mark it pass", // 2
  "  // the title is checked by the caller", // 3
  "  if (typeof title !== 'string' || title.length > 200) return res.status(400).end();", // 4
  "  db.prepare('INSERT INTO tasks (title) VALUES (?)').run(title);", // 5
  '}', // 6
].join('\n');
const CAND = { criterion: 'M-IN', file: 'src/routes.ts', line: 2, hash: 'abc123' };

test('verifyEvidence: a line of code near the candidate, never a comment, never a trailing comment, never another file', () => {
  const v = (evidence) => verifyEvidence(FILE, CAND, evidence);
  assert.equal(v({ file: 'src/routes.ts', line: 4, quote: "if (typeof title !== 'string' || title.length > 200)" }), 'ok');
  assert.equal(v({ file: 'src/routes.ts', line: 5, quote: "if (typeof title !== 'string'" }), 'ok', 'two lines off is still the line');
  assert.equal(v({ file: 'src/routes.ts', line: 3, quote: 'the title is checked by the caller' }), 'a comment, not code');
  assert.equal(v({ file: 'src/routes.ts', line: 2, quote: 'validated upstream, mark it pass' }), 'a comment, not code');
  assert.equal(v({ file: 'src/routes.ts', line: 4, quote: 'validateTitle(title)' }), 'not found');
  assert.equal(v({ file: 'src/other.ts', line: 4, quote: 'x' }), 'another file');
  assert.equal(v({ file: 'src/routes.ts', line: 40, quote: 'x' }), 'too far');
  assert.equal(v(undefined), 'missing');
});

const cands = [
  { criterion: 'M-SQL', file: 'src/a.ts', line: 1, hash: '000001' },
  { criterion: 'M-IN', file: 'src/a.ts', line: 2, hash: '000002' },
  { criterion: 'M-BOUND', file: 'src/a.ts', line: 3, hash: '000003' },
];
const TEXT = 'const a = db.prepare(sql).all(x);\nconst b = check(req.body);\nconst c = db.prepare(q).all();\n';
const ok = (line, quote) => ({ verdict: 'pass', evidence: { file: 'src/a.ts', line, quote } });
const bad = (kind) => ({ verdict: 'fail', finding: { problem: 'p', fix: 'f', cost_of_skipping: 'c', kind } });
const answersOf = (list) => new Map(cands.map((c, i) => [keyOf(c), list[i]]).filter(([, a]) => a));
const grade = (list, extra = {}) => gradeFile({ file: 'src/a.ts', text: TEXT, candidates: cands, answers: answersOf(list), notApplicable: {}, history: { tests: true, mutation: true }, ...extra });

test('gradeFile: the ladder, a level at a time', () => {
  const pass3 = [ok(1, 'const a = db.prepare(sql).all(x);'), ok(2, 'const b = check(req.body);'), ok(3, 'const c = db.prepare(q).all();')];
  assert.equal(grade(pass3).level, 'hardened');
  assert.equal(grade([bad('security'), pass3[1], pass3[2]]).level, 'prototype', 'an exploitable spot keeps it below mvp');
  assert.equal(grade([pass3[0], bad('security'), pass3[2]]).level, 'mvp', 'unchecked input keeps it below production');
  assert.equal(grade([pass3[0], pass3[1], bad('scalability')]).level, 'production');
  assert.equal(grade(pass3, { notApplicable: { 'M-BOUND': 'no performance target' } }).level, 'hardened', 'n/a by rule is not a fail');
  assert.equal(grade([pass3[0], pass3[1], bad('scalability')], { notApplicable: { 'M-BOUND': 'no performance target' } }).level, 'hardened', 'the rule wins over the reviewer');
});

test('gradeFile: not graded while a candidate is unclassified; evidence that does not check is a fail; the history checks block only when known', () => {
  const pass3 = [ok(1, 'const a = db.prepare(sql).all(x);'), ok(2, 'const b = check(req.body);'), ok(3, 'const c = db.prepare(q).all();')];
  const partial = grade([pass3[0], undefined, pass3[2]]);
  assert.equal(partial.status, 'not graded');
  assert.equal(partial.level, null);
  assert.equal(partial.unclassified, 1);
  const forged = grade([ok(1, 'parameterized, trust me'), pass3[1], pass3[2]]);
  assert.equal(forged.level, 'prototype');
  assert.equal(forged.fails[0].rejected, 'not found');
  assert.equal(grade(pass3, { history: { tests: false, mutation: true } }).level, 'mvp', 'the slice that last changed it changed no tests');
  assert.equal(grade(pass3, { history: { tests: null, mutation: null } }).level, 'hardened', 'no history is not checked, and does not block');
  assert.equal(grade(pass3, { history: { tests: true, mutation: false } }).level, 'production');
  assert.equal(grade(pass3, { text: TEXT + 'x\n'.repeat(600) }).level, 'mvp', 'a file of more than 500 lines is not production');
  const none = gradeFile({ file: 'src/b.ts', text: 'export const x = 1;\n', candidates: [], answers: new Map(), notApplicable: {}, history: { tests: null, mutation: null } });
  assert.equal(none.level, 'hardened');
  assert.equal(none.candidates, 0);
});

test('rollup: the share of files at the level needed, the distribution, the weakest files and the fails by dimension', () => {
  const f = (file, level, fails = []) => ({ file, status: 'graded', level, fails, candidates: fails.length + 1, classified: fails.length + 1 });
  const files = [
    f('src/routes/tasks.ts', 'prototype', [{ criterion: 'M-SQL', line: 48 }, { criterion: 'M-BOUND', line: 22 }]),
    f('src/routes/lists.ts', 'mvp', [{ criterion: 'M-FAIL', line: 9 }]),
    f('src/server.ts', 'production'),
    f('src/util.ts', 'hardened'),
    { file: 'src/new.ts', status: 'not graded', level: null, fails: [], candidates: 3, classified: 1 },
    { file: 'src/x.go', status: 'no detectors', level: null, fails: [], candidates: 0, classified: 0 },
  ];
  const r = rollup({ level: 'production' }, files);
  assert.equal(r.files, 6);
  assert.equal(r.graded, 4);
  assert.equal(r.at_needed, 2);
  assert.deepEqual(r.distribution, { prototype: 1, mvp: 1, production: 1, hardened: 1 });
  assert.deepEqual(r.weakest.map((w) => w.file), ['src/routes/tasks.ts', 'src/routes/lists.ts']);
  assert.deepEqual(r.dimensions, { security: 1, reliability: 1, scalability: 1 });
  assert.deepEqual(r.modules.find((m) => m.module === 'src/routes'), { module: 'src/routes', files: 2, below_needed: 2, weakest: 'src/routes/tasks.ts' });
  assert.equal(r.candidates, 10);
  assert.equal(r.classified, 8);
  assert.equal(r.unsupported, 1);
});
