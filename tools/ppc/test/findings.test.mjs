import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { findingsOf, proposeFindings, readSarif, renderFindings } from '../src/findings.mjs';
import { LifecycleError } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';

// What a scanner found, read from its SARIF report (docs/standards.md, "What a scanner finds"; ROADMAP.md, row 5). Only what a slice added is
// proposed, one debt entry per rule and component, and a report that cannot be trusted is "not known", never "nothing found".

const RULES = [
  { id: 'DS-0002', shortDescription: { text: "Image user should not be 'root'" }, defaultConfiguration: { level: 'error' }, helpUri: 'https://example.com/ds-0002', properties: { 'security-severity': '8.0', tags: ['security'] } },
  { id: 'py.eval', shortDescription: { text: 'Semgrep Finding: py.eval' }, fullDescription: { text: 'Code from outside is run.' }, defaultConfiguration: { level: 'warning' }, properties: { tags: ['security'] } },
  { id: 'style', shortDescription: { text: 'Long line in here' }, defaultConfiguration: { level: 'note' } },
];
const at = (ruleId, uri, startLine, more = {}) => ({ ruleId, message: { text: 'token SECRET-IN-MESSAGE' }, locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine, snippet: { text: 'SECRET-IN-SNIPPET' } } } }], ...more });
const sarif = (results, run = {}) => JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Scan It', semanticVersion: '1.2.3', rules: RULES } }, results, ...run }] });

test('readSarif: rule, place and severity; the message and the code, which may carry a secret, are never kept', () => {
  const r = readSarif(sarif([at('DS-0002', 'src/a%20b.py', 3), at('py.eval', 'src/x.py', 1), at('style', 'src/x.py', 2)]));
  assert.deepEqual(r.findings.map((f) => [f.rule, f.uri, f.line, f.level]), [['DS-0002', 'src/a b.py', 3, 'high'], ['py.eval', 'src/x.py', 1, 'medium'], ['style', 'src/x.py', 2, 'low']]);
  assert.equal(r.findings[1].text, 'Code from outside is run.');
  assert.deepEqual(r.unknown, []);
  assert.doesNotMatch(JSON.stringify(r), /SECRET/);
});

test('readSarif: what a person silenced, what passed and what is gone are not findings', () => {
  const r = readSarif(sarif([at('style', 'a', 1, { suppressions: [{ kind: 'inSource' }] }), at('style', 'a', 1, { suppressions: [{ kind: 'external', status: 'rejected' }] }), at('style', 'a', 1, { kind: 'pass' }), at('style', 'a', 1, { baselineState: 'absent' })]));
  assert.equal(r.findings.length, 1);
});

test('readSarif: a report that cannot be trusted says why', () => {
  const why = (text) => readSarif(text).unknown.join(' ');
  assert.match(why('not json'), /cannot be read/);
  assert.match(why('{}'), /no run/);
  assert.match(why(JSON.stringify({ runs: [{ tool: { driver: { name: 'x' } } }] })), /no results/);
  assert.match(why(sarif([], { invocations: [{ executionSuccessful: false }] })), /did not finish/);
  // Semgrep 1.190.0 with a configuration it cannot load: it says it was successful, with no result
  assert.match(why(sarif([], { invocations: [{ executionSuccessful: true, toolExecutionNotifications: [{ level: 'error', message: { text: 'HTTP 404' } }] }] })), /error/);
  assert.equal(why(sarif([], { invocations: [{ executionSuccessful: true, toolExecutionNotifications: [{ level: 'warning' }] }] })), '');
});

/** The example with a file from before and one the slice SL-001 adds; the backend claims src/. */
function project(t, opts) {
  const r = repo(t, opts);
  const paths = loadProject(r.dir).blueprint.data.components.filter((c) => c.paths);
  const folder = paths[0].paths[0].replace(/\*.*$/, '').replace(/\/$/, '');
  const old = r.commit('old', { [`${folder}/old.py`]: 'eval(x)\n' });
  r.commit('build(SL-001): it', { [`${folder}/new.py`]: 'ok\neval(y)\neval(z)\n', [`${folder}/old.py`]: 'eval(x)\nok\neval(w)\n', Dockerfile: 'FROM x\n' });
  return { ...r, folder, component: paths[0].id, old };
}
const reported = (p, more = []) => [readSarif(sarif([at('py.eval', `${p.folder}/old.py`, 1), at('py.eval', `${p.folder}/old.py`, 3), at('py.eval', `${p.folder}/new.py`, 2), at('py.eval', `${p.folder}/new.py`, 3), at('DS-0002', 'Dockerfile', 1), ...more]))];
const debt = (p) => loadProject(p.dir).debt.flatMap((d) => d.data.entries).filter((e) => e.origin.type === 'finding');

test('findings: new is a line the slice wrote; the rest was there before', (t) => {
  const p = project(t);
  const of = (opts) => findingsOf(p.dir, reported(p), opts).findings.map((f) => f.state);
  for (const from of [{ slice: 'SL-001' }, { since: p.old }]) assert.deepEqual(of(from), ['before', 'new', 'new', 'new', 'new']);
  assert.throws(() => findingsOf(p.dir, reported(p), { slice: 'SL-999' }), LifecycleError);
});

test('findings: a file outside the project is counted and never opened', (t) => {
  const p = project(t, { inside: 'app' });
  const out = findingsOf(p.dir, [readSarif(sarif([at('py.eval', '../../../../etc/passwd', 1), at('py.eval', 'other/x.py', 1), at('py.eval', `app/${p.folder}/new.py`, 2), at('py.eval', `file://${p.dir}/${p.folder}/new.py`, 3)]))], { since: p.old });
  assert.equal(out.outside, 2);
  assert.deepEqual(out.findings.map((f) => [f.file, f.line]), [[`${p.folder}/new.py`, 2], [`${p.folder}/new.py`, 3]]);
});

test('proposeFindings: one entry per rule and component, what was there before once, and nothing twice', (t) => {
  const p = project(t);
  const run = (opts = {}) => proposeFindings(p.dir, reported(p), { slice: 'SL-001', today: '2026-12-31', ...opts });
  const out = run();
  assert.deepEqual(out.unowned.map((f) => f.file), ['Dockerfile']);
  const [fresh, before] = debt(p);
  assert.equal(debt(p).length, 2);
  assert.equal(fresh.status, 'proposed');
  assert.equal(fresh.kind, 'security');
  assert.equal(fresh.component, p.component);
  assert.equal(fresh.cost_of_delay.level, 'medium');
  assert.match(fresh.title, /3 places/);
  assert.match(fresh.description, /new\.py:2/);
  assert.equal(fresh.origin.also.length, 2);
  assert.match(before.origin.ref, /:before$/);
  assert.deepEqual(validateModel(loadProject(p.dir)).filter((f) => f.severity === 'error'), []);
  assert.deepEqual(run().created, []);
  assert.ok(findingsOf(p.dir, reported(p), { slice: 'SL-001' }).findings.some((f) => f.state === 'known' && f.debt === fresh.id));
  // the line moved: it is the same finding
  p.git('add', '-A');
  p.commit('build(SL-001): move', { [`${p.folder}/new.py`]: 'ok\nok\neval(y)\neval(z)\n' });
  const moved = [readSarif(sarif([at('py.eval', `${p.folder}/new.py`, 3)]))];
  assert.equal(findingsOf(p.dir, moved, { slice: 'SL-001' }).findings[0].state, 'known');
  const image = [readSarif(sarif([at('DS-0002', 'Dockerfile', 1)]))];
  assert.equal(proposeFindings(p.dir, image, { slice: 'SL-001', component: p.component }).created.length, 1, 'the person says who owns the Dockerfile');
  assert.equal(debt(p).at(-1).cost_of_delay.level, 'high');
});

test('proposeFindings: --only takes the ones a person picked, and refuses any other', (t) => {
  const p = project(t);
  const run = (only) => proposeFindings(p.dir, reported(p), { slice: 'SL-001', only });
  assert.throws(() => run(['nope.py:1']), LifecycleError);
  assert.throws(() => run([`${p.folder}/old.py:1`]), /not new/);
  run([`${p.folder}/new.py:2`]);
  assert.equal(debt(p).length, 1);
  assert.equal(run(['py.eval']).created.length, 1, 'or every place of a rule');
  assert.doesNotMatch(debt(p)[0].description, /new\.py:3/);
});

test('renderFindings: a report not known is said first and never reads as all well', (t) => {
  const p = project(t);
  const bad = findingsOf(p.dir, [readSarif('x')], {});
  assert.match(renderFindings(bad), /not known/i);
  assert.doesNotMatch(renderFindings(bad), /nothing/i);
  assert.match(renderFindings(findingsOf(p.dir, [readSarif(sarif([]))], {})), /nothing/i);
});

test('CLI: ppc findings ends with 0, 1 or 3, with or without a project, and proposes only when asked', (t) => {
  const p = project(t);
  const file = join(p.top, '.git/r.sarif');
  const run = (text, ...args) => {
    p.write({ '.git/r.sarif': text });
    return spawnSync('node', [CLI, 'findings', ...args, '--from', file, p.dir], { encoding: 'utf8' });
  };
  assert.equal(run(sarif([]), 'SL-001').status, 0);
  const found = run(sarif([at('py.eval', `${p.folder}/new.py`, 2)]), 'SL-001');
  assert.equal(found.status, 1, found.stderr);
  assert.match(found.stdout, /new\.py:2/);
  assert.equal(debt(p).length, 0);
  assert.equal(run('x', 'SL-001').status, 3);
  assert.equal(run(sarif([at('py.eval', `${p.folder}/new.py`, 2)]), 'SL-001', '--propose-debt').status, 0);
  assert.equal(debt(p).length, 1);
  assert.equal(spawnSync('node', [CLI, 'findings', p.dir], { encoding: 'utf8' }).status, 2);
  p.git('rm', '-rqf', '.sddpp', '.architect');
  assert.equal(run(sarif([at('py.eval', `${p.folder}/new.py`, 2)]), '--since', p.old).status, 1);
});
