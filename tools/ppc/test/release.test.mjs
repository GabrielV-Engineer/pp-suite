import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { NOT_CHECKED, releaseFacts, renderRelease } from '../src/release.mjs';
import { nextJson, nextSteps, renderNext } from '../src/next.mjs';
import { measure } from '../src/gitmeasure.mjs';
import { recordMaturity } from '../src/maturity.mjs';
import { CLI, lines, repo } from './helpers.mjs';

// `ppc release-check` gathers what is already on record and says what holds the project up before production. It must never say more than
// it knows: a check with no data is not a pass, and what pp-suite cannot see is always listed.

/** A project with everything done and decided: each test breaks one thing. */
function finished(t) {
  const r = repo(t);
  const model = loadProject(r.dir);
  for (const s of model.slices) s.data.status = 'done';
  for (const d of model.debt) for (const e of d.data.entries) e.status = 'dropped';
  model.changeRequests = [];
  const facts = (findings = []) => releaseFacts(r.dir, model, findings);
  const slice = (id) => model.slices.find((s) => s.data.id === id).data;
  /** An audit for a slice, with a commit of its own that adds `files`. */
  const close = (id, audit, files = { [`backend/src/${id}.ts`]: lines(1) }) => {
    const sha = r.commit(`build(${id}): x`, files);
    const { production_lines, test_lines } = measure(r.dir, sha);
    slice(id).audit = { commits: [{ sha, kind: 'build' }], production_lines, test_lines, ...audit };
  };
  return { ...r, model, facts, slice, close };
}
const check = (f, topic) => f.checks.find((c) => c.topic === topic);
const blocking = (f) => f.checks.filter((c) => c.state === 'blocks').map((c) => c.topic);
const PASSED = { suite: { command: 'npm test', failed: 0 } };

test('a finished project: nothing holds it up, and what pp-suite cannot check is still said', (t) => {
  const p = finished(t);
  p.close('SL-008', PASSED);
  const f = p.facts();
  assert.deepEqual(blocking(f), []);
  const text = renderRelease(f);
  assert.match(text, /nothing pp-suite checks holds it up/);
  assert.doesNotMatch(text, /ready for production/i);
  for (const x of NOT_CHECKED) assert.ok(text.includes(x), x);
  assert.match(text, /not a certificate/);
});

test('features: an unfinished slice of a must capability holds it up; a should or could one is only said', (t) => {
  const p = finished(t);
  const must = p.model.blueprint.data.capabilities.find((c) => c.id === 'CAP-001');
  must.priority = 'must';
  p.slice('SL-004').status = 'planned';
  assert.deepEqual(blocking(p.facts()), ['Features']);
  assert.match(check(p.facts(), 'Features').text, /SL-004/);
  must.priority = 'could';
  assert.deepEqual(blocking(p.facts()), []);
  assert.ok(p.facts().warnings.some((w) => /SL-004/.test(w)));
});

test('features: the skeleton and any slice in progress hold it up, whatever the capability', (t) => {
  const p = finished(t);
  p.slice('SL-001').status = 'ready';
  assert.deepEqual(blocking(p.facts()), ['Features']);
  p.slice('SL-001').status = 'done';
  p.slice('SL-008').status = 'in_progress';
  assert.deepEqual(blocking(p.facts()), ['Features']);
  p.slice('SL-008').status = 'dropped';
  assert.deepEqual(blocking(p.facts()), []);
});

test('bugs: a fix that is not finished holds it up, of any capability, and is said once', (t) => {
  const p = finished(t);
  for (const c of p.model.blueprint.data.capabilities) c.priority = 'must';
  Object.assign(p.slice('SL-007'), { type: 'fix', status: 'planned' });
  assert.deepEqual(blocking(p.facts()), ['Bugs']);
  assert.equal(renderRelease(p.facts()).split('SL-007').length, 2);
});

test('debt: a high cost of waiting holds it up until it is paid or a person accepts it; the rest is counted', (t) => {
  const p = finished(t);
  const [entry] = p.model.debt.flatMap((d) => d.data.entries);
  entry.cost_of_delay.level = 'high';
  for (const status of ['proposed', 'open', 'scheduled']) {
    entry.status = status;
    assert.deepEqual(blocking(p.facts()), ['Technical debt'], status);
  }
  for (const status of ['accepted', 'dropped', 'paid']) {
    entry.status = status;
    assert.deepEqual(blocking(p.facts()), [], status);
  }
  Object.assign(entry, { status: 'open', cost_of_delay: { level: 'medium', rationale: 'x' } });
  assert.deepEqual(blocking(p.facts()), []);
  assert.ok(p.facts().warnings.some((w) => /1 medium/.test(w)));
});

test('debt: each entry with a lower cost of waiting is named with when it falls due, the dearer first', (t) => {
  const p = finished(t);
  const list = p.model.debt[0].data.entries;
  const base = { ...list[0] };
  const entry = (n, level, over) => ({ ...base, id: `DEBT-BE-${100 + n}`, status: 'open', paid_by: undefined, trigger: `Before event ${n}.`, cost_of_delay: { level, rationale: 'x' }, ...over });
  const named = () => p.facts().warnings.filter((w) => /DEBT-BE-/.test(w));
  list.push(entry(1, 'low'), entry(2, 'medium', { status: 'scheduled', paid_by: 'SL-004' }), entry(3, 'low', { status: 'paid' }));
  assert.deepEqual(named(), ['DEBT-BE-102 (medium, SL-004 pays it), due: Before event 2.', 'DEBT-BE-101 (low), due: Before event 1.']);
  assert.deepEqual(blocking(p.facts()), [], 'naming it does not hold anything up');
  for (let n = 4; n <= 8; n++) list.push(entry(n, 'low'));
  assert.equal(named().length, 5);
  assert.ok(p.facts().warnings.some((w) => /and 2 more.*\.sddpp\/debt\.yaml/.test(w)));
});

test('tests: a suite that failed at the last close holds it up; an older failure does not', (t) => {
  const p = finished(t);
  p.close('SL-007', { suite: { command: 'npm test', failed: 2 } });
  assert.deepEqual(blocking(p.facts()), ['Tests']);
  assert.match(check(p.facts(), 'Tests').text, /2 tests failed.*SL-007/);
  // closed later although its id is lower: the order is git's, not the ids'
  p.close('SL-002', PASSED);
  assert.equal(check(p.facts(), 'Tests').state, 'ok');
});

test('tests: with no run on record, or code changed since, it is not a pass', (t) => {
  const p = finished(t);
  assert.equal(check(p.facts(), 'Tests').state, 'unknown');
  p.close('SL-002', PASSED);
  p.commit('docs', { 'docs/a.md': 'a\n', '.sddpp/x.txt': 'x\n', 'AGENTS.md': 'x\n', '.gitignore': 'x\n', '.github/workflows/pp.yml': 'x\n' });
  assert.equal(check(p.facts(), 'Tests').state, 'ok', 'documents and records are not code');
  p.write({ 'package-lock.json': '{}\n' });
  assert.equal(check(p.facts(), 'Tests').state, 'unknown', 'a dependency can break the suite');
  rmSync(join(p.dir, 'package-lock.json'));
  p.write({ 'backend/src/SL-002.ts': lines(4) });
  assert.equal(check(p.facts(), 'Tests').state, 'unknown', 'not committed yet is changed too');
  p.commit('hotfix', {});
  assert.equal(check(p.facts(), 'Tests').state, 'unknown');
  assert.match(renderRelease(p.facts()), /^\? Tests .*SL-002.*changed since/m);
  assert.deepEqual(blocking(p.facts()), []);
});

test('quality targets: the last measurement counts; never measured is only said', (t) => {
  const p = finished(t);
  const qa = p.model.blueprint.data.quality_attributes[0].id;
  assert.ok(p.facts().warnings.some((w) => /never measured/.test(w)));
  assert.equal(check(p.facts(), 'Quality targets'), undefined);
  const measured = (met) => ({ measurements: [{ qa, command: 'x y', value: '1', met }] });
  p.close('SL-007', measured(false));
  assert.deepEqual(blocking(p.facts()), ['Quality targets']);
  assert.match(check(p.facts(), 'Quality targets').text, new RegExp(qa));
  p.close('SL-002', measured(true));
  assert.deepEqual(blocking(p.facts()), []);
});

test('maturity: files not graded, or below the level the design needs, hold it up; a component with no files does not', (t) => {
  const p = finished(t);
  const maturity = () => {
    p.model.maturity = loadProject(p.dir).maturity;
    return check(p.facts(), 'Code maturity');
  };
  assert.equal(maturity(), undefined, 'nothing to grade is not a pass');
  p.commit('code', { 'src/util.js': 'export const twice = (n) => n * 2;\n' });
  assert.equal(maturity().state, 'blocks');
  assert.match(maturity().text, /not graded.*backend/);
  assert.equal(maturity().command, '/pp-maturity backend');
  recordMaturity(p.dir, 'backend', { answers: [] });
  assert.equal(maturity().state, 'ok');
  p.commit('too long', { 'src/long.js': 'export const a = 1;\n'.repeat(600) });
  assert.equal(maturity().state, 'blocks');
  assert.match(maturity().text, /below the level.*backend \(1 file\)/);
  p.commit('input', { 'src/in.js': 'export const f = (req) => req.body.name;\n' });
  assert.match(maturity().text, /not graded, or only in part: backend/, 'a new candidate nobody classified');
});

test('contract: an error holds it up and says the rest was not looked at; a warning does not', (t) => {
  const p = finished(t);
  assert.deepEqual(blocking(p.facts([{ severity: 'warning', rule: 'W01', file: 'a', message: 'm' }])), []);
  const f = p.facts([{ severity: 'error', rule: 'T01', file: 'a', message: 'm' }]);
  assert.deepEqual(blocking(f), ['Contract']);
  assert.equal(f.checks.length, 1);
  assert.match(renderRelease(f), /nothing else was looked at/i);
});

test('contract: an audit that git does not back holds it up', (t) => {
  const p = finished(t);
  p.close('SL-002', PASSED);
  p.slice('SL-002').audit.commits.push({ sha: 'd'.repeat(40), kind: 'build' });
  assert.ok(blocking(p.facts()).includes('Contract'));
});

test('design, standards and looks that wait are said and hold nothing up', (t) => {
  const p = finished(t);
  p.model.changeRequests = [{ data: { id: 'CR-0009', status: 'open', title: 'x' } }];
  const standards = p.model.standards.data.standards;
  Object.assign(standards.find((s) => s.id === 'security'), { decision: 'later' });
  Object.assign(p.slice('SL-007'), { closed_on: '2099-01-01', glanced_by: undefined });
  const f = p.facts();
  assert.deepEqual(blocking(f), []);
  for (const what of [/CR-0009/, /security/, /look/]) assert.ok(f.warnings.some((w) => what.test(w)), String(what));
});

test('a long list is cut at five, with the total', (t) => {
  const p = finished(t);
  for (const s of p.model.slices) if (s.data.id !== 'SL-001') Object.assign(s.data, { type: 'fix', status: 'planned' });
  assert.match(check(p.facts(), 'Bugs').text, /^7 fixes not finished: SL-002, SL-003, SL-004, SL-005, SL-006 and 2 more$/);
});

const run = (...args) => spawnSync(process.execPath, [CLI, 'release-check', ...args], { encoding: 'utf8' });

test('the command: 1 when something holds it up, 2 when it cannot be checked, and it writes nothing', (t) => {
  const r = repo(t);
  const out = run(r.dir);
  assert.equal(out.status, 1, out.stderr);
  assert.match(out.stdout, /✗ Features/);
  const json = run(r.dir, '--json');
  assert.equal(json.status, 1);
  assert.deepEqual(Object.keys(JSON.parse(json.stdout)), ['project', 'holds_up', 'checks', 'warnings', 'not_checked']);
  assert.equal(r.git('status', '--porcelain'), '');

  const empty = mkdtempSync(join(tmpdir(), 'ppc-empty-'));
  t.after(() => rmSync(empty, { recursive: true, force: true }));
  assert.equal(run(empty).status, 2);
  rmSync(join(r.dir, '.git'), { recursive: true });
  const noGit = run(r.dir);
  assert.equal(noGit.status, 2);
  assert.match(noGit.stderr, /git/);
});

test('ppc next points at it only when every slice is done, and /pp runs it then or when asked', (t) => {
  const p = finished(t);
  const done = nextSteps(p.model, []);
  assert.match(renderNext(done), /ppc release-check/);
  assert.equal(nextJson(done).release_check, 'ppc release-check');
  p.slice('SL-008').status = 'planned';
  const more = nextSteps(p.model, []);
  assert.doesNotMatch(renderNext(more), /release-check/);
  assert.equal(nextJson(more).release_check, null);
  const skill = readFileSync(new URL('../../../sdd-pp/skills/pp/SKILL.md', import.meta.url), 'utf8');
  assert.match(skill, /allowed-tools:.*Bash\(ppc release-check \*\)/);
  assert.match(skill.replace(/\s+/g, ' '), /`release_check`.*ready for production/);
});

test('tests: what ppc ran at the close counts; a close with failing tests holds it up; a count the agent wrote is said to be so', (t) => {
  const p = finished(t);
  p.close('SL-007', { suite: { command: 'npm test', passed: false, seconds: 4 }, suite_override_reason: 'The fold is redesigned next.' });
  assert.equal(check(p.facts(), 'Tests').state, 'blocks');
  p.slice('SL-007').audit.suite = { command: 'npm test', passed: true, seconds: 4 };
  assert.equal(check(p.facts(), 'Tests').state, 'ok');
  assert.doesNotMatch(check(p.facts(), 'Tests').text, /agent/);
  p.slice('SL-007').audit.suite = PASSED.suite;
  assert.match(check(p.facts(), 'Tests').text, /agent/);
});
