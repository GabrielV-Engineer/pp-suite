import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { approve, approveSlice, start } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { repo } from './helpers.mjs';
import { close, code, git, ppc, project, put } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-33: one inbox for the decisions that wait in every folder. An answer names its slice, its folder and, for red
// tests, the commit the person saw, so it cannot be spent on anything else.

const ask = (dir) => {
  const r = ppc(dir, 'ask', 'inbox', '--all');
  return r.status === 0 ? JSON.parse(r.stdout) : null;
};
const commands = (asked) => asked.questions.map((q) => q.options[0].label.split(' — ').at(-1));
const status = (dir, id) => loadProject(dir).slices.find((s) => s.data.id === id).data;
/** What a chat in `cwd` would do: the hooks of the guard, with the answer of a person and then the command. */
const SCRIPTS = fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/scripts/python/', import.meta.url));
const hook = (script, cwd, payload) => spawnSync('python3', [join(SCRIPTS, script)], { cwd, input: JSON.stringify({ session_id: 'S1', permission_mode: 'bypassPermissions', cwd, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } }).status;
const answer = (cwd, q, label) => hook('record_answer.py', cwd, { tool_name: 'AskUserQuestion', tool_use_id: `t${Math.random()}`, tool_input: { questions: [q] }, tool_response: { answers: { [q.question]: label } } });
const lets = (cwd, command) => hook('guard.py', cwd, { tool_name: 'Bash', tool_input: { command } }) === 0;
const RED = (id) => ({ [`tests/${id}.test.ts`]: `${id}\n` });
function red(f, id) {
  approveSlice(f, id, 'owner');
  start(f, id);
  put(f, RED(id));
  git(f, 'add', 'tests');
  git(f, 'commit', '-qm', `red(${id}): tests`);
}

test('the slices whose folders are ready are approved together, each in its own folder', (t) => {
  const p = project(t, { ids: ['SL-003', 'SL-004'] });
  const asked = ask(p.dir);
  assert.deepEqual(commands(asked).slice(0, 2), ['ppc approve SL-003 ../app-SL-003', 'ppc approve SL-004 ../app-SL-004']);
  assert.equal(new Set(asked.questions.map((q) => q.question)).size, asked.questions.length);
  assert.ok(asked.questions.length <= 4 && asked.questions.every((q) => q.header.length <= 12));
  assert.deepEqual(asked.read.slice(0, 2), ['ppc show SL-003 ../app-SL-003', 'ppc show SL-004 ../app-SL-004']);
  assert.match(ppc(p.dir, 'inbox', '--all').stdout, /SL-003[\s\S]*app-SL-003[\s\S]*SL-004/);
  const next = JSON.parse(ppc(p.dir, 'next', '--json').stdout);
  assert.equal(next.parallel.waiting, 3, 'two approvals and the change SL-004 asked for');
  assert.match(ppc(p.dir, 'next').stdout, /ppc inbox --all/);
  assert.equal(ppc(p.dir, 'approve', 'SL-003', '../app-SL-003', '--by', 'Owner').status, 0);
  assert.equal(status(p.folder('SL-003'), 'SL-003').status, 'ready');
  assert.equal(status(p.dir, 'SL-003').status, 'planned', 'the main folder stays as it was');
  assert.equal(commands(ask(p.dir))[0], 'ppc approve SL-004 ../app-SL-004');
});

test('from another folder the same decisions are named from there', (t) => {
  const p = project(t, { ids: ['SL-003', 'SL-004'] });
  assert.deepEqual(commands(ask(p.folder('SL-003'))).slice(0, 2), ['ppc approve SL-003', 'ppc approve SL-004 ../app-SL-004']);
});

test('a slice that has its folder is not approved in the main one', (t) => {
  const p = project(t);
  const r = ppc(p.dir, 'approve', 'SL-003', '--by', 'Owner');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /app-SL-003/);
});

test('red tests come first, and the yes is for that slice, that folder and those tests', (t) => {
  const p = project(t, { ids: ['SL-003', 'SL-004', 'SL-006'], mode: 'strict' });
  const [three, six] = ['SL-003', 'SL-006'].map(p.folder);
  red(three, 'SL-003');
  red(six, 'SL-006');
  const asked = ask(p.dir);
  const at = git(six, 'rev-parse', '--short=12', 'HEAD');
  assert.equal(commands(asked)[1], `ppc approve SL-006 --red ${at} ../app-SL-006`);
  assert.match(asked.questions[1].question, /tests\/SL-006\.test\.ts/);
  assert.equal(commands(asked)[2], 'ppc approve SL-004 ../app-SL-004');

  // the person says yes to SL-006 only
  answer(p.dir, asked.questions[1], asked.questions[1].options[0].label);
  const yes = commands(asked)[1];
  for (const other of [commands(asked)[0], `ppc approve SL-006 --red ${at} ../app-SL-003`, 'ppc approve', 'cd ../app-SL-003 && ppc approve', 'cd ../app-SL-006 && ppc approve SL-006']) assert.equal(lets(p.dir, other), false, other);
  assert.equal(lets(six, `ppc approve SL-006 --red ${at}`), false, 'the chat of that folder was not given the answer');
  assert.equal(lets(p.dir, yes), true);
  assert.equal(lets(p.dir, yes), false, 'once');
  assert.equal(ppc(p.dir, ...yes.split(' ').slice(1), '--by', 'Owner').status, 0);
  assert.equal(status(six, 'SL-006').phase, 'green');
  assert.equal(status(three, 'SL-003').phase, 'red');
});

test('a design change that a slice asked for is decided in the folder of that slice, before the approvals once it holds it up', (t) => {
  const p = project(t, { ids: ['SL-003', 'SL-004'] });
  const change = 'ppc decide-change CR-0001 --accept ../app-SL-004';
  assert.equal(commands(ask(p.dir))[2], change);
  approveSlice(p.folder('SL-004'), 'SL-004', 'owner');
  start(p.folder('SL-004'), 'SL-004');
  const list = commands(ask(p.dir));
  assert.equal(list[0], change);
  assert.equal(list.filter((c) => c.includes('CR-0001')).length, 1);
  assert.equal(ppc(p.dir, ...change.split(' ').slice(1), '--by', 'Owner').status, 0);
  assert.equal(loadProject(p.folder('SL-004')).changeRequests.find((c) => c.data.id === 'CR-0001').data.status, 'accepted');
});

test('red tests that changed after the question are not approved by its answer', (t) => {
  const p = project(t, { mode: 'strict' });
  const f = p.folder('SL-003');
  red(f, 'SL-003');
  const [yes] = commands(ask(p.dir));
  put(f, { 'tests/SL-003.test.ts': 'weaker\n' });
  git(f, 'commit', '-qam', 'red(SL-003): less');
  const r = ppc(p.dir, ...yes.split(' ').slice(1), '--by', 'Owner');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /since you were asked/);
  assert.equal(status(f, 'SL-003').phase, 'red');
  assert.throws(() => approve(f, 'SL-001', { by: 'Owner', red: 'abc123def456' }), /red/, 'and it approves no other thing');
  assert.equal(ppc(f, 'approve', '--by', 'Owner').status, 0, 'a person in a terminal still types the short one');
});

test('the debt a slice leaves is asked once, for its folder, and after what holds a chat up', (t) => {
  const p = project(t, { ids: ['SL-003', 'SL-004'] });
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  const debt = (id, from) => `  - id: ${id}\n    component: frontend\n    title: Left for later\n    description: A shortcut this slice took, to be paid later.\n    kind: design\n    origin: { type: slice, ref: ${from} }\n    created: 2026-10-24\n    proposed_by: ai\n    cost_of_delay: { level: low, rationale: Nothing depends on it yet. }\n    trigger: When the next slice touches it.\n    status: proposed\n`;
  const register = (dir) => join(dir, '.sddpp/debt.yaml');
  appendFileSync(register(f), debt('DEBT-FE-901', 'SL-003') + debt('DEBT-FE-902', 'SL-001'));
  const list = commands(ask(p.dir));
  assert.equal(list[0], 'ppc approve SL-004 ../app-SL-004');
  assert.deepEqual(list.filter((c) => c.includes('DEBT-FE-901')), ['ppc approve DEBT-FE-901 ../app-SL-003']);
  assert.doesNotMatch(ppc(p.dir, 'inbox', '--all').stdout, /DEBT-FE-902/, 'another slice left it');
  const text = ppc(p.dir, 'inbox', '--all').stdout;
  for (const e of loadProject(p.dir).debt.flatMap((d) => d.data.entries).filter((x) => x.status === 'proposed')) assert.equal(text.split(`${e.id} `).length, 2, `${e.id} is in every folder and is listed once`);
  // once the main folder has it, joined and decided, the copy in the slice's folder asks nothing
  appendFileSync(register(p.dir), debt('DEBT-FE-901', 'SL-003'));
  assert.equal(ppc(p.dir, 'approve', 'DEBT-FE-901', '--by', 'Owner').status, 0);
  assert.doesNotMatch(ppc(p.dir, 'inbox', '--all').stdout, /DEBT-FE-901/);
});

test('a folder name with a space is quoted in the option, and the guard still finds it', (t) => {
  const p = project(t);
  const place = `${p.base}/my app`;
  git(p.dir, 'worktree', 'move', p.folder('SL-003'), place);
  const asked = ask(p.dir);
  const [yes] = commands(asked);
  assert.equal(yes, 'ppc approve SL-003 "../my app"');
  answer(p.dir, asked.questions[0], asked.questions[0].options[0].label);
  assert.equal(lets(p.dir, yes), true);
});

test('with one folder, ppc inbox and ppc ask inbox say what they said, and nothing is added to ppc next', (t) => {
  const r = repo(t);
  const [plain, asked] = [ppc(r.dir, 'inbox').stdout, ppc(r.dir, 'ask', 'inbox').stdout];
  assert.doesNotMatch(plain + asked, /--all|app-/);
  assert.doesNotMatch(ppc(r.dir, 'next').stdout, /--all/);
  writeFileSync(join(r.dir, '.sddpp/parallel.yaml'), 'pace: assisted\ndecided_by: Owner\ndecided_on: 2026-12-30\n');
  assert.equal(ppc(r.dir, 'inbox').stdout, plain);
  assert.ok(!JSON.parse(ppc(r.dir, 'next', '--json').stdout).parallel?.waiting);
});
