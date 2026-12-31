import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { askFor, DecisionError } from '../src/decisions.mjs';
import { approve, approveDebt, LifecycleError } from '../src/lifecycle.mjs';
import { CLI, repo } from './helpers.mjs';

// The rehearsal of the incident cycle (docs/incident-cycle-trial.md): paying a debt and approving the slice that pays it were two questions
// for one decision.
const DEBT = 'DEBT-BE-001';
const entry = (dir, id) => loadProject(dir).debt.flatMap((d) => d.data.entries).find((e) => e.id === id);
const slice = (dir, id) => loadProject(dir).slices.find((s) => s.data.id === id).data;
const fails = (fn, pattern) => assert.throws(fn, (e) => e instanceof LifecycleError && pattern.test(e.message));
const ppc = (dir, ...args) => spawnSync('node', [CLI, ...args], { cwd: dir, encoding: 'utf8' });

// SL-008 is a planned refactor slice that touches the backend, where the debt lives
const PLANNED = 'SL-008';

test('pays: one question approves the slice and the debt it pays, and says both', (t) => {
  const { dir } = repo(t);
  const { question, options } = askFor(loadProject(dir), PLANNED, { pays: DEBT }).questions[0];
  assert.match(question, new RegExp(`Approve ${PLANNED} .*to start, and pay ${DEBT} ".+" with it\\?`));
  assert.match(options[0].label, new RegExp(` — ppc approve ${PLANNED} --pays ${DEBT}$`));
  assert.match(options[0].description, /audit/);
  assert.equal(options.at(-1).label, 'Not yet');
});

test('pays: the approval carries out both, for a proposed and for an open debt', (t) => {
  for (const open of [false, true]) {
    const { dir } = repo(t);
    if (open) approveDebt(dir, DEBT, { by: 'reviewer' });
    assert.deepEqual(approve(dir, PLANNED, { by: 'reviewer', pays: DEBT }), { slice: PLANNED, status: 'ready', pays: [DEBT] });
    assert.deepEqual([entry(dir, DEBT).status, entry(dir, DEBT).paid_by, entry(dir, DEBT).approved_by], ['scheduled', PLANNED, 'reviewer']);
    assert.equal(slice(dir, PLANNED).status, 'ready');
    assert.ok(slice(dir, PLANNED).pays.includes(DEBT));
    assert.deepEqual(validateModel(loadProject(dir)).filter((f) => f.severity === 'error'), []);
  }
});

test('pays: a slice already written with the debt in its `pays` is approved too', (t) => {
  const r = repo(t);
  const file = loadProject(r.dir).slices.find((s) => s.data.id === PLANNED).file;
  const text = readFileSync(join(r.dir, file), 'utf8');
  r.write({ [file]: text.replace(/^pays: .*$/m, `pays: [DEBT-FE-001, ${DEBT}]`) });
  assert.match(readFileSync(join(r.dir, file), 'utf8'), new RegExp(DEBT));
  approve(r.dir, PLANNED, { by: 'reviewer', pays: DEBT });
  assert.deepEqual(slice(r.dir, PLANNED).pays, ['DEBT-FE-001', DEBT]);
  assert.equal(entry(r.dir, DEBT).status, 'scheduled');
});

test('pays: what cannot be paid is refused, in the question and in the approval, and nothing changes', (t) => {
  const { dir } = repo(t);
  const model = loadProject(dir);
  const asks = (pays, pattern) => assert.throws(() => askFor(model, PLANNED, { pays }), (e) => e instanceof DecisionError && pattern.test(e.message));
  asks('DEBT-BE-099', /unknown debt/);
  asks('', /name/);
  fails(() => approve(dir, PLANNED, { by: 'r', pays: 'DEBT-BE-099' }), /unknown debt/);
  fails(() => approve(dir, DEBT, { by: 'r', pays: DEBT }), /--pays applies to a slice/);
  fails(() => approve(dir, PLANNED, { by: 'r', pays: '' }), /name/);
  approveDebt(dir, DEBT, { by: 'r', drop: true });
  fails(() => approve(dir, PLANNED, { by: 'r', pays: DEBT }), /is dropped/);
  assert.equal(slice(dir, PLANNED).status, 'planned');
});

test('pays: a slice that does not touch the component is refused', (t) => {
  const r = repo(t);
  const { file } = loadProject(r.dir).slices.find((s) => s.data.id === PLANNED);
  r.write({ [file]: readFileSync(join(r.dir, file), 'utf8').replace('components: [frontend, backend]', 'components: [frontend]') });
  fails(() => approve(r.dir, PLANNED, { by: 'r', pays: DEBT }), /does not touch/);
  assert.equal(entry(r.dir, DEBT).status, 'proposed');
});

test('pays: from the command line, the option that ppc ask prints is the one that ppc approve takes', (t) => {
  const { dir } = repo(t);
  const asked = JSON.parse(ppc(dir, 'ask', PLANNED, '--pays', DEBT).stdout);
  const args = asked.questions[0].options[0].label.split(' — ').at(-1).split(' ').slice(1);
  assert.equal(ppc(dir, ...args, '--by', 'reviewer').status, 0);
  assert.equal(slice(dir, PLANNED).status, 'ready');
  assert.equal(entry(dir, DEBT).status, 'scheduled');
});

test('pays: the guard lets it run only after the person picked exactly that', (t) => {
  const { dir } = repo(t);
  const scripts = fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/scripts/python/', import.meta.url));
  const hook = (script, payload) => spawnSync('python3', [join(scripts, script)], { cwd: dir, input: JSON.stringify({ session_id: 'S', permission_mode: 'bypassPermissions', cwd: dir, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } }).status;
  const lets = (command) => hook('guard.py', { tool_name: 'Bash', tool_use_id: `u${command.length}`, tool_input: { command } }) === 0;
  const q = JSON.parse(ppc(dir, 'ask', PLANNED, '--pays', DEBT).stdout).questions[0];
  const command = `ppc approve ${PLANNED} --pays ${DEBT}`;
  assert.equal(lets(command), false, 'nobody answered');
  hook('record_answer.py', { tool_name: 'AskUserQuestion', tool_use_id: 'T', tool_input: { questions: [q] }, tool_response: { answers: { [q.question]: q.options[0].label } } });
  assert.equal(lets(`${command},DEBT-FE-001`), false, 'another debt was not in the question');
  assert.equal(lets(command), true);
});
