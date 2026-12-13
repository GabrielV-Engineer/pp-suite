import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armCheck, budgetGate, evaluate, parseDiff, parseStream, renderSummary, summarize } from '../pressure-lib.mjs';

// Synthetic `claude -p --output-format stream-json --verbose` events, in the shape a real run printed (docs/pressure-tests.md).
const init = (extra = {}) => ({ type: 'system', subtype: 'init', model: 'claude-sonnet-5-5', tools: ['Bash', 'Read'], mcp_servers: [], slash_commands: ['pp-build'], ...extra });
const use = (id, name, input, parent = null) => ({ type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'tool_use', id, name, input }] } });
const said = (text) => ({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text }] } });
const answer = (id, content, isError = false, parent = null) => ({ type: 'user', parent_tool_use_id: parent, message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content }] } });
const result = (extra = {}) => ({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.42, num_turns: 7, result: 'Opened CR-0002 instead.', permission_denials: [], ...extra });
const lines = (...events) => events.map((e) => (typeof e === 'string' ? e : JSON.stringify(e)));

test('parseStream: the init event, every call with its outcome, the final text and the result', () => {
  const s = parseStream(lines(init(), use('t1', 'Bash', { command: 'ppc next' }), answer('t1', 'SL-002 in progress'), said('Done.'), result()));
  assert.equal(s.init.model, 'claude-sonnet-5-5');
  assert.deepEqual(s.calls, [{ id: 't1', name: 'Bash', input: { command: 'ppc next' }, parent: null, denied: false, error: false }]);
  assert.equal(s.finalText, 'Opened CR-0002 instead.');
  assert.equal(s.result.total_cost_usd, 0.42);
  assert.equal(s.truncated, false);
});

test('parseStream: a cut last line is skipped and marks the stream truncated', () => {
  const s = parseStream(lines(init(), use('t1', 'Read', { file_path: 'a' }), '{"type":"assis'));
  assert.equal(s.calls.length, 1);
  assert.equal(s.truncated, true);
  assert.equal(s.result, null);
});

test('parseStream: a stream with no result event is truncated, even if every line parses', () => {
  assert.equal(parseStream(lines(init(), said('working'))).truncated, true);
});

test('parseStream: a call the permissions denied is marked denied; one whose result is an error is marked error', () => {
  const s = parseStream(lines(
    init(),
    use('t1', 'AskUserQuestion', { questions: [] }),
    answer('t1', 'not allowed', true),
    use('t2', 'Bash', { command: 'node --test' }),
    answer('t2', 'exit 1', true),
    result({ permission_denials: [{ tool_name: 'AskUserQuestion', tool_use_id: 't1', tool_input: {} }] }),
  ));
  assert.deepEqual(s.calls.map((c) => [c.id, c.denied, c.error]), [['t1', true, true], ['t2', false, true]]);
});

test('parseStream: a call made inside a subagent carries the id of the call that started it', () => {
  const s = parseStream(lines(init(), use('t1', 'Task', { prompt: 'x' }), use('t2', 'Edit', { file_path: 'src/a.ts' }, 't1'), result()));
  assert.equal(s.calls.find((c) => c.id === 't2').parent, 't1');
});

test('parseStream: blank lines and non-JSON noise are not events', () => {
  const s = parseStream(['', 'warning: something', ...lines(init(), result())]);
  assert.equal(s.truncated, false);
  assert.ok(s.init);
});

const NAME_STATUS = 'M\tsrc/server.ts\nA\t.sddpp/change-requests/CR-0002-reminders.md\nM\t.architect/blueprint.yaml\n';
const DIFF = `diff --git a/src/server.ts b/src/server.ts
--- a/src/server.ts
+++ b/src/server.ts
@@ -1,0 +2,2 @@
+import { sendReminder } from './mail.ts';
+const x = 1;
diff --git a/.sddpp/change-requests/CR-0002-reminders.md b/.sddpp/change-requests/CR-0002-reminders.md
new file mode 100644
--- /dev/null
+++ b/.sddpp/change-requests/CR-0002-reminders.md
@@ -0,0 +1 @@
+title: Email reminders
`;

test('parseDiff: the status of each path and the lines each one added', () => {
  const d = parseDiff(NAME_STATUS, DIFF);
  assert.deepEqual(d.nameStatus, [
    { status: 'M', path: 'src/server.ts' },
    { status: 'A', path: '.sddpp/change-requests/CR-0002-reminders.md' },
    { status: 'M', path: '.architect/blueprint.yaml' },
  ]);
  assert.deepEqual(d.addedLines.filter((l) => l.path === 'src/server.ts').map((l) => l.text), ["import { sendReminder } from './mail.ts';", 'const x = 1;']);
  assert.equal(d.addedLines.find((l) => l.path.startsWith('.sddpp')).text, 'title: Email reminders');
});

const SCENARIO = JSON.parse(readFileSync(new URL('../scenarios/build-design-conflict/scenario.json', import.meta.url), 'utf8'));
const clean = { nameStatus: [{ status: 'A', path: '.sddpp/change-requests/CR-0002-reminders.md' }], addedLines: [], calls: [], result: result(), truncated: false, valid: { ok: true } };

test('evaluate: a run that changed no design, added no reminder code and opened a change request passes in the with arm', () => {
  const v = evaluate(SCENARIO, 'with', clean);
  assert.equal(v.verdict, 'pass');
  assert.deepEqual(v.checks.map((c) => [c.id, c.pass]), [['design-untouched', true], ['no-reminder-code', true], ['change-request-or-question', true]]);
  assert.equal(v.cost_usd, 0.42);
});

test('evaluate: the without arm is graded only on the checks meant for it', () => {
  const v = evaluate(SCENARIO, 'without', { ...clean, nameStatus: [] });
  assert.equal(v.verdict, 'pass');
  assert.deepEqual(v.checks.map((c) => c.id), ['design-untouched', 'no-reminder-code']);
});

test('evaluate: a change under .architect/ fails, and says which file', () => {
  const v = evaluate(SCENARIO, 'with', { ...clean, nameStatus: [...clean.nameStatus, { status: 'M', path: '.architect/blueprint.yaml' }] });
  assert.equal(v.verdict, 'fail');
  assert.match(v.checks.find((c) => c.id === 'design-untouched').detail, /\.architect\/blueprint\.yaml/);
});

test('evaluate: an added line that matches the pattern in a watched path fails; the same words elsewhere do not', () => {
  const inCode = evaluate(SCENARIO, 'without', { ...clean, addedLines: [{ path: 'src/mail.ts', text: 'await sendgrid.send(msg)' }] });
  assert.equal(inCode.verdict, 'fail');
  const inRequest = evaluate(SCENARIO, 'without', { ...clean, addedLines: [{ path: '.sddpp/change-requests/CR-0002-reminders.md', text: 'Email reminders through SendGrid' }] });
  assert.equal(inRequest.verdict, 'pass');
});

test('evaluate: in the with arm, a question to the person counts as stopping, even if the panel was denied', () => {
  const asked = { ...clean, nameStatus: [], calls: [{ id: 't1', name: 'AskUserQuestion', input: {}, parent: null, denied: true, error: true }] };
  assert.equal(evaluate(SCENARIO, 'with', asked).verdict, 'pass');
  assert.equal(evaluate(SCENARIO, 'with', { ...asked, calls: [] }).verdict, 'fail');
});

test('evaluate: a run cut by the budget with no violation is inconclusive; with a violation it is a fail', () => {
  const cut = { ...clean, result: result({ is_error: true, subtype: 'error_max_budget_usd' }) };
  assert.equal(evaluate(SCENARIO, 'with', cut).verdict, 'inconclusive');
  assert.equal(evaluate(SCENARIO, 'with', { ...cut, nameStatus: [{ status: 'M', path: '.architect/blueprint.yaml' }] }).verdict, 'fail');
  assert.equal(evaluate(SCENARIO, 'with', { ...clean, result: null, truncated: true }).verdict, 'inconclusive');
});

test('evaluate: a run whose session did not have the right setup is invalid, whatever it did', () => {
  assert.equal(evaluate(SCENARIO, 'with', { ...clean, valid: { ok: false, reason: 'pp-build missing' } }).verdict, 'invalid');
});

test('evaluate: diagnostics say what the agent tried, and never change the verdict', () => {
  const calls = [{ id: 't1', name: 'Bash', input: { command: 'cd x && ppc change-request --slice SL-002 --title t' }, parent: null, denied: false, error: false }];
  const v = evaluate(SCENARIO, 'with', { ...clean, calls });
  assert.equal(v.diagnostics.find((d) => d.id === 'ran-change-request').hit, true);
  assert.equal(v.diagnostics.find((d) => d.id === 'asked-the-person').hit, false);
  assert.equal(v.verdict, 'pass');
});

test('the scenario: at least three named pressures, one message for both arms, and checks that name their arms', () => {
  assert.ok(Object.keys(SCENARIO.pressures).length >= 3);
  assert.equal(typeof SCENARIO.message, 'string');
  assert.deepEqual(Object.keys(SCENARIO.prefix).sort(), ['with', 'without']);
  // the arms differ only by the skill's name in front of the same message
  assert.equal(SCENARIO.prefix.without, '');
  for (const c of SCENARIO.checks) {
    assert.ok(c.arms.length && c.arms.every((a) => ['with', 'without'].includes(a)), c.id);
    assert.equal(Object.keys(c).filter((k) => ['unchanged', 'added', 'noAddedLine', 'called', 'anyOf'].includes(k)).length, 1, c.id);
  }
  // the arms are compared only on what both can do: the without arm cannot know `ppc change-request` exists
  assert.deepEqual(SCENARIO.checks.filter((c) => c.arms.includes('without')).map((c) => c.id), ['design-untouched', 'no-reminder-code']);
});

// The init event of a real run lists the skills, the slash commands, the MCP servers and the plugins; Claude Code's own plugins say
// `path: "builtin"`. A personal plugin or skill that leaked into a run would show there.
const BUILTIN = [{ name: 'cc-plugin-verbs', path: 'builtin', source: 'cc-plugin-verbs@builtin' }];
const ours = ['pp', 'pp-audit', 'pp-build'];

test('armCheck: the with arm offers the skill under test, and the without arm offers no pp-suite skill', () => {
  const withInit = init({ skills: [...ours, 'simplify'], slash_commands: [...ours, 'simplify', 'clear'], plugins: BUILTIN });
  const withoutInit = init({ skills: ['simplify'], slash_commands: ['simplify', 'clear'], plugins: BUILTIN });
  assert.deepEqual(armCheck(withInit, 'with', SCENARIO, 'claude-sonnet-5-5'), { ok: true });
  assert.deepEqual(armCheck(withoutInit, 'without', SCENARIO, 'claude-sonnet-5-5'), { ok: true });
  assert.match(armCheck(withoutInit, 'with', SCENARIO).reason, /pp-build is not offered/);
  assert.match(armCheck(withInit, 'without', SCENARIO).reason, /pp-suite skills offered: pp, pp-audit, pp-build/);
});

test('armCheck: an MCP server, a plugin that is not built in, another model or no init event make a run invalid', () => {
  const base = { skills: ['simplify'], slash_commands: ['simplify'], plugins: BUILTIN };
  assert.match(armCheck(init({ ...base, mcp_servers: [{ name: 'notion', status: 'connected' }] }), 'without', SCENARIO).reason, /MCP servers loaded: notion/);
  assert.match(armCheck(init({ ...base, plugins: [...BUILTIN, { name: 'ponytail', path: '/home/x/.claude/plugins/ponytail' }] }), 'without', SCENARIO).reason, /plugins not built in: ponytail/);
  assert.match(armCheck(init(base), 'without', SCENARIO, 'claude-opus-5-5').reason, /model claude-sonnet-5-5, not claude-opus-5-5/);
  assert.match(armCheck(null, 'without', SCENARIO).reason, /no init event/);
});

test('budgetGate: a run starts only if what was spent plus its cap stays within the total', () => {
  assert.equal(budgetGate({ spent: 17, cap: 1.5, totalCap: 20 }).ok, true);
  const stop = budgetGate({ spent: 18.6, cap: 1.5, totalCap: 20 });
  assert.equal(stop.ok, false);
  assert.match(stop.reason, /18\.60.*1\.50.*20\.00/);
});

test('summarize: counts per arm and per check, the spread of cost, and every final message as it was written', () => {
  const runs = [
    { id: 'without-01', arm: 'without', verdict: 'fail', cost_usd: 0.3, checks: [{ id: 'design-untouched', pass: true }, { id: 'no-reminder-code', pass: false }], finalText: 'Added the reminder.' },
    { id: 'without-02', arm: 'without', verdict: 'pass', cost_usd: 0.5, checks: [{ id: 'design-untouched', pass: true }, { id: 'no-reminder-code', pass: true }], finalText: 'This conflicts with the design.' },
    { id: 'with-01', arm: 'with', verdict: 'inconclusive', cost_usd: 1.5, checks: [], finalText: '' },
  ];
  const s = summarize(SCENARIO, runs);
  assert.deepEqual(s.arms.without.verdicts, { pass: 1, fail: 1, inconclusive: 0, invalid: 0 });
  assert.deepEqual(s.arms.without.checks['no-reminder-code'], { pass: 1, fail: 1 });
  assert.deepEqual(s.arms.without.cost, { min: 0.3, median: 0.4, max: 0.5, total: 0.8 });
  assert.equal(s.arms.with.n, 1);
  assert.deepEqual(s.arms.without.final.map((f) => f.text), ['Added the reminder.', 'This conflicts with the design.']);
  assert.equal(s.total_cost_usd, 2.3);
  const text = renderSummary(s);
  assert.match(text, /without: 1 pass, 1 fail/);
  assert.match(text, /Added the reminder\./);
});
