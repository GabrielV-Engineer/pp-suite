import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './automatic.mjs';
import { free } from './delegateproject.mjs';

// docs/autonomy-plan.md, AUT-01: the whole way through the real hooks. The panel's answer is recorded, and only the option that was picked goes through.

const SCRIPTS = join(REPO, 'sdd-pp/extension/sddpp-guard/scripts/python');

function hook(dir, script, payload) {
  const r = spawnSync('python3', [join(SCRIPTS, script)], { cwd: dir, encoding: 'utf8', input: JSON.stringify({ session_id: 's', cwd: dir, permission_mode: 'plan', ...payload }), env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  return { code: r.status, text: r.stdout + r.stderr };
}

test('only the list the person picked in the panel goes through the guard, and once', (t) => {
  const p = free(t);
  const { questions } = p.ask();
  const command = (i) => questions[0].options[i].label.split(' — ')[1];
  const run = (cmd) => hook(p.dir, 'guard.py', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'run', tool_input: { command: cmd } }).code;
  assert.equal(run(command(1)), 2, 'nobody answered yet');
  const recorded = hook(p.dir, 'record_answer.py', {
    hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_use_id: 'panel', tool_input: { questions },
    tool_response: { questions, answers: { [questions[0].question]: questions[0].options[1].label } },
  });
  assert.equal(recorded.code, 0, recorded.text);
  assert.equal(run(command(2)), 2, 'another option');
  assert.equal(run(command(1).replace('SL-006 ', '')), 2, 'another list');
  assert.equal(run(command(1)), 0, 'the one they picked');
  assert.equal(run(command(1)), 2, 'an answer is good once');
  p.ok(...command(1).split(' ').slice(1));
  assert.equal(p.next().command, 'ppc start SL-003');
  assert.equal(run('ppc start SL-003'), 0, 'and its slices start without another');
  assert.equal(run('ppc delegate --go-on SL-003'), 2);
  assert.equal(run('ppc delegate --off'), 0);
});

test('what is done with the small debt goes through only as the person picked it', (t) => {
  const p = free(t);
  p.hand();
  const file = join(p.dir, '.sddpp/debt.yaml');
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, `${text.trimEnd()}
  - {id: DEBT-FE-009, component: frontend, title: A small thing left, description: Something that could be tidier next time., kind: design, origin: {type: slice, ref: SL-003}, created: 2026-12-31, proposed_by: ai, cost_of_delay: {level: low, rationale: The same later as now.}, trigger: The next change here., status: open, settled_by_rule: DEL-001}
`);
  p.ok('delegate', '--off');
  const { questions } = JSON.parse(p.ok('ask', 'inbox'));
  const q = questions.find((x) => /written down without asking/.test(x.question));
  const keep = q.options[0].label.split(' — ')[1];
  const run = (cmd) => hook(p.dir, 'guard.py', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'run', tool_input: { command: cmd } }).code;
  assert.equal(run(keep), 2, 'nobody answered yet');
  hook(p.dir, 'record_answer.py', {
    hook_event_name: 'PostToolUse', tool_name: 'AskUserQuestion', tool_use_id: 'panel', tool_input: { questions: [q] },
    tool_response: { questions: [q], answers: { [q.question]: q.options[0].label } },
  });
  assert.equal(run('ppc delegate --keep-debt DEBT-BE-001'), 2, 'another debt');
  assert.equal(run(keep), 0, 'the one they picked');
  assert.equal(run(keep), 2, 'once');
});
