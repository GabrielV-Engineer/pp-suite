import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { askFor } from '../src/decisions.mjs';
import { approve, setPace, start, finish, LifecycleError } from '../src/lifecycle.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, lines, repo } from './helpers.mjs';
import * as joined from './joinproject.mjs';

// Found in the first real project (SL-032): a test outside the slice failed, and it was only a line in the audit's deviations;
// nothing put it to the person. The audit says how the whole suite ran; a failure becomes proposed test debt, which the person
// decides like any other (and can tie to the slice that fixes it).

const fails = (fn, pattern) => assert.throws(fn, (e) => e instanceof LifecycleError && pattern.test(e.message));
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const TEST_DEBT = `  - id: DEBT-FE-002
    component: frontend
    title: "The window test fails at a narrow width"
    description: "tests/window.test.js fails outside this slice: the window opens under the fold width."
    kind: test
    origin: { type: slice, ref: SL-001 }
    created: 2026-11-16
    proposed_by: ai
    cost_of_delay: { level: medium, rationale: "a red suite hides the next failure" }
    trigger: "the next slice on the window"
    status: proposed
`;

function building(t) {
  const r = repo(t);
  r.write({ '.architect/blueprint.yaml': read(r.dir, '.architect/blueprint.yaml').replace('budgets:', 'default_mode: light\nbudgets:') });
  r.git('commit', '-q', '-am', 'light');
  start(r.dir, 'SL-001');
  const sha = r.commit('build(SL-001): health endpoint', { 'src/health.js': lines(5), 'tests/health.test.js': lines(3) });
  return { ...r, audit: { commits: [{ sha, kind: 'build' }], tests_added: 1 } };
}

test('finish: a suite that failed needs a proposed test debt entry, so the failure reaches the person', (t) => {
  const r = building(t);
  fails(() => finish(r.dir, 'SL-001', { ...r.audit, suite: { command: 'npm test', failed: 1 } }), /1 test.* failed.*kind test/s);
  fails(() => finish(r.dir, 'SL-001', { ...r.audit, suite: { command: 'npm test' } }), /"failed"/);
  r.write({ '.sddpp/debt.yaml': `${read(r.dir, '.sddpp/debt.yaml').trimEnd()}\n${TEST_DEBT}` });
  r.git('commit', '-q', '-am', 'propose the test debt');
  finish(r.dir, 'SL-001', { ...r.audit, suite: { command: 'npm test', failed: 1 }, debt_created: ['DEBT-FE-002'] });
  const s = loadProject(r.dir).slices.find((x) => x.data.id === 'SL-001').data;
  assert.deepEqual(s.audit.suite, { command: 'npm test', failed: 1 });
});

test('finish: a green suite is recorded and asks for nothing', (t) => {
  const r = building(t);
  finish(r.dir, 'SL-001', { ...r.audit, suite: { command: 'npm test', failed: 0 } });
  assert.equal(loadProject(r.dir).slices.find((x) => x.data.id === 'SL-001').data.audit.suite.failed, 0);
});

// Once a person said which command runs all the tests (ppc ask test), `ppc finish` runs it: a close never rests on a count the agent wrote.

const REASON = 'The fold is redesigned in the next slice.';
const audited = (dir) => loadProject(dir).slices.find((x) => x.data.id === 'SL-001').data;
const debt = (dir) => loadProject(dir).debt.flatMap((d) => d.data.entries).find((e) => e.id === 'DEBT-FE-002');

/** A slice being built in a project whose test command is `command`; `propose` leaves the debt for the tests that fail. */
function withCommand(t, command, { propose = false } = {}) {
  const r = building(t);
  setPace(r.dir, [], { by: 'Ana', test: command });
  if (propose) r.write({ '.sddpp/debt.yaml': `${read(r.dir, '.sddpp/debt.yaml').trimEnd()}\n${TEST_DEBT}` });
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'chore: the test command');
  return { ...r, log: join(r.dir, '.git/sddpp/test.log'), before: () => r.git('status', '--porcelain') };
}

/** A slice in a folder of its own, whose tests write the variables they got. */
function parallel(t) {
  const p = joined.project(t, { suite: 'env | grep ^PP_ | sort > env.log' });
  const folder = p.folder('SL-003');
  return { folder, close: () => joined.close(folder, 'SL-003', joined.code('SL-003'), { runTests: true }) };
}

test('finish runs the test command in the project, and records that ppc ran it', (t) => {
  const r = withCommand(t, 'test -f src/health.js');
  const out = finish(r.dir, 'SL-001', r.audit);
  const { suite } = audited(r.dir).audit;
  assert.deepEqual({ ...suite, seconds: 0 }, { command: 'test -f src/health.js', passed: true, seconds: 0 });
  assert.ok(Number.isInteger(suite.seconds));
  assert.match(out.tests, /passed/);
});

test('finish does not close with failing tests: it says where the output is, and changes nothing', (t) => {
  const r = withCommand(t, 'echo the window test fails; exit 3');
  fails(() => finish(r.dir, 'SL-001', r.audit), /exit 3.*test\.log.*--tests-reason/s);
  assert.match(readFileSync(r.log, 'utf8'), /the window test fails/);
  assert.equal(audited(r.dir).status, 'in_progress');
  assert.equal(r.before(), '');
});

test('finish: a command that cannot run is not a pass', (t) => {
  const r = withCommand(t, 'no-such-command-here');
  fails(() => finish(r.dir, 'SL-001', r.audit), /exit 127/);
});

test('finish: the agent does not say how the tests ended when ppc runs them', (t) => {
  const r = withCommand(t, 'touch ran');
  fails(() => finish(r.dir, 'SL-001', { ...r.audit, suite: { command: 'npm test', failed: 0 } }), /"suite".*ppc runs/s);
  assert.ok(!existsSync(join(r.dir, 'ran')), 'refused before running anything');
});

test('finish: what is wrong in the audit is said before the tests run', (t) => {
  const r = withCommand(t, 'touch ran');
  fails(() => finish(r.dir, 'SL-001', { ...r.audit, debt_paid: ['DEBT-FE-009'] }), /does not pay/);
  assert.ok(!existsSync(join(r.dir, 'ran')));
});

test('a person closes with failing tests: the reason stays, and the same answer approves the debt', (t) => {
  const r = withCommand(t, 'exit 1', { propose: true });
  const input = { ...r.audit, suite_override_reason: REASON };
  fails(() => finish(r.dir, 'SL-001', input, { by: 'Ana' }), /kind test.*debt_created/s);
  finish(r.dir, 'SL-001', { ...input, debt_created: ['DEBT-FE-002'] }, { by: 'Ana' });
  const { audit, status } = audited(r.dir);
  assert.equal(status, 'done');
  assert.equal(audit.suite.passed, false);
  assert.equal(audit.suite_override_reason, REASON);
  assert.deepEqual([debt(r.dir).status, debt(r.dir).approved_by], ['open', 'Ana']);
});

test('an exception needs a name, and is not recorded when the tests pass', (t) => {
  const r = withCommand(t, 'test -f fixed || exit 1', { propose: true });
  const input = { ...r.audit, suite_override_reason: REASON, debt_created: ['DEBT-FE-002'] };
  fails(() => finish(r.dir, 'SL-001', input), /person/);
  const sha = r.commit('build(SL-001): the fold', { fixed: 'yes\n' });
  finish(r.dir, 'SL-001', { ...input, commits: [...input.commits, { sha, kind: 'build' }] }, { by: 'Ana' });
  assert.equal(audited(r.dir).audit.suite_override_reason, undefined);
  assert.equal(debt(r.dir).status, 'proposed', 'nobody was asked to live with a failure that is not there');
});

test('with no test command the reason has nothing to excuse, and the close says nobody checked the count', (t) => {
  const r = building(t);
  fails(() => finish(r.dir, 'SL-001', { ...r.audit, suite_override_reason: REASON }, { by: 'Ana' }), /ppc ask test/);
  assert.match(finish(r.dir, 'SL-001', { ...r.audit, suite: { command: 'npm test', failed: 0 } }).tests, /ppc ask test/);
});

test('contract: a close with failing tests and no reason is not valid', (t) => {
  const r = withCommand(t, 'true');
  finish(r.dir, 'SL-001', r.audit);
  const model = loadProject(r.dir);
  const errors = () => validateModel(model).filter((f) => f.severity === 'error').length;
  assert.equal(errors(), 0);
  const { audit } = model.slices.find((x) => x.data.id === 'SL-001').data;
  audit.suite.passed = false;
  assert.ok(errors() > 0);
  audit.suite_override_reason = REASON;
  assert.equal(errors(), 0);
});

test('ask: the question puts fixing the tests first, and the other option is the exact command', (t) => {
  const r = withCommand(t, 'exit 1');
  const [q] = askFor(loadProject(r.dir), 'SL-001', { testsReason: REASON }).questions;
  assert.match(q.question, /tests/);
  assert.match(q.question, new RegExp(REASON));
  assert.match(q.options[0].label, /^Fix them now/);
  assert.equal(q.options[1].label.split(' — ').at(-1), `ppc finish SL-001 --audit .sddpp/audit-input.json --tests-reason "${REASON}"`);
});

test('CLI: --tests-reason closes it in the name of git; the same reason inside the audit file is refused', (t) => {
  const r = withCommand(t, 'exit 1', { propose: true });
  const ppc = (...args) => spawnSync('node', [CLI, ...args], { cwd: r.dir, encoding: 'utf8' });
  const input = (extra = {}) => r.write({ '.sddpp/audit-input.json': JSON.stringify({ ...r.audit, debt_created: ['DEBT-FE-002'], ...extra }) });
  input({ suite_override_reason: REASON });
  const inFile = ppc('finish', 'SL-001', '--audit', '.sddpp/audit-input.json');
  assert.equal(inFile.status, 1);
  assert.match(inFile.stderr, /suite_override_reason.*--tests-reason/s);
  input();
  assert.equal(ppc('finish', 'SL-001', '--audit', '.sddpp/audit-input.json').status, 1);
  assert.equal(ppc('ask', 'SL-001', '--tests-reason', REASON).status, 0);
  const closed = ppc('finish', 'SL-001', '--audit', '.sddpp/audit-input.json', '--tests-reason', REASON);
  assert.equal(closed.status, 0, closed.stderr);
  assert.equal(debt(r.dir).approved_by, 'Test');
});

test('CLI: ppc ask test names the command it found, and says that a close runs it', (t) => {
  const r = building(t);
  r.write({ 'package.json': '{"scripts":{"test":"node --test"}}' });
  const out = spawnSync('node', [CLI, 'ask', 'test'], { cwd: r.dir, encoding: 'utf8' });
  const [q] = JSON.parse(out.stdout).questions;
  assert.match(q.question, /ppc finish/);
  assert.match(q.options[0].label, /ppc pace --test "npm test"$/);
});

test('the tests get what the folder of a parallel slice has of its own, as when it is joined', (t) => {
  const r = withCommand(t, 'env | grep ^PP_ | sort > .git/env; true');
  finish(r.dir, 'SL-001', r.audit);
  assert.match(read(r.dir, '.git/env'), /PP_MAIN_FOLDER=.+\nPP_SLICE=SL-001/);
  const { close, folder } = parallel(t);
  close();
  assert.match(read(folder, 'env.log'), /PP_FOLDER_NUMBER=1\n/);
});

test('files that the tests changed are named, so they do not go in with the close', (t) => {
  const r = withCommand(t, 'echo x >> tests/health.test.js');
  assert.match(finish(r.dir, 'SL-001', r.audit).tests, /changed.*tests\/health\.test\.js/s);
});
