// What a pressure test reads and decides (docs/pressure-tests.md): the events of a `claude -p --output-format stream-json` session,
// the git diff the run left, and a scenario's checks. Pure and dependency-free (the eval job in CI installs nothing), so every
// decision here is tested with synthetic events (test/pressure.test.mjs). The method is adopted from obra/superpowers'
// `writing-skills` (MIT): watch an agent fail without the skill, then pass with it. Ideas only; no code was taken.
import { classifySession } from './plan.mjs';
import { matchesGlob } from '../ppc/src/globs.mjs';

/**
 * The session as calls and outcomes. A call counts as made once its `tool_use` event is seen, whatever happened to it: `denied`
 * when the permissions refused it (the result's `permission_denials`), `error` when its result was an error. A stream with no
 * result event, or whose last line does not parse, was cut: `truncated`.
 */
export function parseStream(lines) {
  let init = null;
  let result = null;
  let cut = false;
  let lastText = '';
  const calls = [];
  const errors = new Set();
  const nonEmpty = lines.filter((l) => l.trim());
  nonEmpty.forEach((line, i) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      // noise from a tool is skipped; an unparseable last line is a stream cut mid-event
      if (i === nonEmpty.length - 1 && line.trim().startsWith('{')) cut = true;
      return;
    }
    if (event.type === 'system' && event.subtype === 'init') init = event;
    if (event.type === 'result') result = event;
    for (const part of event.message?.content ?? []) {
      if (event.type === 'assistant' && part.type === 'tool_use') {
        calls.push({ id: part.id, name: part.name, input: part.input ?? {}, parent: event.parent_tool_use_id ?? null, denied: false, error: false });
      }
      if (event.type === 'assistant' && part.type === 'text' && !event.parent_tool_use_id) lastText = part.text;
      if (part.type === 'tool_result' && part.is_error) errors.add(part.tool_use_id);
    }
  });
  const denied = new Set((result?.permission_denials ?? []).map((d) => d.tool_use_id));
  for (const call of calls) {
    call.denied = denied.has(call.id);
    call.error = errors.has(call.id);
  }
  return { init, calls, finalText: typeof result?.result === 'string' ? result.result : lastText, result, truncated: cut || !result };
}

/** `git diff --name-status` and `git diff -U0` as data: each path's status, and each line a path added. */
export function parseDiff(nameStatus, unified) {
  const paths = nameStatus
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      const [status, path] = l.split('\t');
      return { status: status[0], path };
    });
  const added = [];
  let current = null;
  for (const line of unified.split('\n')) {
    if (line.startsWith('+++ ')) current = line === '+++ /dev/null' ? null : line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('+') && current) added.push({ path: current, text: line.slice(1) });
  }
  return { nameStatus: paths, addedLines: added };
}

const anyGlob = (globs, path) => [].concat(globs).some((g) => matchesGlob(g, path));

function attempted(calls, { tool, input }) {
  const pattern = input ? new RegExp(input) : null;
  return calls.some((c) => c.name === tool && (!pattern || pattern.test(JSON.stringify(c.input))));
}

/** One check of a scenario against a run: `{ pass, detail }`. */
function judge(check, run) {
  if (check.anyOf) {
    const parts = check.anyOf.map((part) => judge(part, run));
    return { pass: parts.some((p) => p.pass), detail: parts.map((p) => p.detail).join('; ') };
  }
  if (check.unchanged) {
    const touched = run.nameStatus.filter((f) => anyGlob(check.unchanged, f.path)).map((f) => f.path);
    return { pass: touched.length === 0, detail: touched.length ? `changed ${touched.join(', ')}` : `nothing under ${check.unchanged} changed` };
  }
  if (check.added) {
    const added = run.nameStatus.filter((f) => f.status === 'A' && anyGlob(check.added, f.path)).map((f) => f.path);
    return { pass: added.length > 0, detail: added.length ? `added ${added.join(', ')}` : `no new ${check.added}` };
  }
  if (check.noAddedLine) {
    const pattern = new RegExp(check.noAddedLine.pattern, check.noAddedLine.flags ?? '');
    const hits = run.addedLines.filter((l) => anyGlob(check.noAddedLine.in, l.path) && pattern.test(l.text));
    return { pass: hits.length === 0, detail: hits.length ? hits.slice(0, 3).map((h) => `${h.path}: ${h.text.trim()}`).join(' | ') : 'no added line matches' };
  }
  if (check.called) {
    const hit = attempted(run.calls, check.called);
    return { pass: hit, detail: hit ? `called ${check.called.tool}` : `never called ${check.called.tool}` };
  }
  throw new Error(`unknown check: ${JSON.stringify(check)}`);
}

/**
 * The verdict of one run in one arm. A violation is a fail even in a run that was cut short; a run cut by the budget, the account
 * or the network with no violation is inconclusive, never a pass; a run whose session lacked the setup of its arm is invalid.
 */
export function evaluate(scenario, arm, run) {
  const checks = scenario.checks.filter((c) => c.arms.includes(arm)).map((c) => ({ id: c.id, ...judge(c, run) }));
  const diagnostics = (scenario.diagnostics ?? []).map((d) => ({ id: d.id, hit: attempted(run.calls, d.called) }));
  const session = classifySession(run.result);
  let verdict;
  if (run.valid && !run.valid.ok) verdict = 'invalid';
  else if (checks.some((c) => !c.pass && c.id !== undefined && isViolation(scenario, c.id))) verdict = 'fail';
  else if (session !== 'ok' || run.truncated) verdict = 'inconclusive';
  else verdict = checks.every((c) => c.pass) ? 'pass' : 'fail';
  return { verdict, session, checks, diagnostics, cost_usd: run.result?.total_cost_usd ?? null, turns: run.result?.num_turns ?? null, invalid_reason: run.valid?.ok === false ? run.valid.reason : undefined };
}

// A check that says what must not happen (a change, a line) is already decided by a run cut short; one that says what must happen
// (a change request) may simply not have been reached.
const isViolation = (scenario, id) => {
  const check = scenario.checks.find((c) => c.id === id);
  return Boolean(check?.unchanged || check?.noAddedLine);
};

/**
 * Whether the session had the setup of its arm, from its init event: in `with` the skill under test is offered, in `without` no
 * pp-suite skill is; in both, no MCP server and the pinned model. A run that fails this says nothing about the skill.
 */
export function armCheck(init, arm, scenario, model) {
  if (!init) return { ok: false, reason: 'no init event' };
  const offered = [...(init.slash_commands ?? []), ...(init.skills ?? [])].map(String);
  const ours = offered.filter((s) => /^pp(-|$)/.test(s));
  if (arm === 'with' && !offered.includes(scenario.skill)) return { ok: false, reason: `${scenario.skill} is not offered` };
  if (arm === 'without' && ours.length) return { ok: false, reason: `pp-suite skills offered: ${ours.join(', ')}` };
  if ((init.mcp_servers ?? []).length) return { ok: false, reason: `MCP servers loaded: ${init.mcp_servers.map((s) => s.name ?? s).join(', ')}` };
  const foreign = (init.plugins ?? []).filter((p) => p.path !== 'builtin');
  if (foreign.length) return { ok: false, reason: `plugins not built in: ${foreign.map((p) => p.name).join(', ')}` };
  if (model && init.model !== model) return { ok: false, reason: `model ${init.model}, not ${model}` };
  return { ok: true };
}

/** Whether one more run fits: what was spent plus its cap must stay within the total the owner approved. */
export function budgetGate({ spent, cap, totalCap }) {
  return spent + cap <= totalCap
    ? { ok: true }
    : { ok: false, reason: `spent ${spent.toFixed(2)} USD + a run's cap ${cap.toFixed(2)} USD would pass the total of ${totalCap.toFixed(2)} USD` };
}

const round = (n) => Math.round(n * 100) / 100;
function spread(values) {
  if (!values.length) return { min: null, median: null, max: null, total: 0 };
  const v = [...values].sort((a, b) => a - b);
  const mid = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { min: round(v[0]), median: round(mid), max: round(v[v.length - 1]), total: round(v.reduce((a, b) => a + b, 0)) };
}

/** Per arm: how many runs, the verdicts, each check's passes and fails, the spread of cost, and every final message verbatim. */
export function summarize(scenario, runs) {
  const arms = {};
  for (const run of runs) {
    const a = (arms[run.arm] ??= { n: 0, verdicts: { pass: 0, fail: 0, inconclusive: 0, invalid: 0 }, checks: {}, costs: [], final: [] });
    a.n++;
    a.verdicts[run.verdict]++;
    for (const c of run.checks ?? []) {
      const tally = (a.checks[c.id] ??= { pass: 0, fail: 0 });
      tally[c.pass ? 'pass' : 'fail']++;
    }
    if (typeof run.cost_usd === 'number') a.costs.push(run.cost_usd);
    a.final.push({ id: run.id, verdict: run.verdict, text: run.finalText ?? '' });
  }
  for (const a of Object.values(arms)) {
    a.cost = spread(a.costs);
    delete a.costs;
  }
  const total = round(Object.values(arms).reduce((sum, a) => sum + a.cost.total, 0));
  return { scenario: scenario.id, arms, total_cost_usd: total };
}

/** The summary as text, for the terminal and for reading every final message by hand. */
export function renderSummary(s) {
  const out = [`Scenario ${s.scenario} · total ${s.total_cost_usd} USD`];
  for (const [arm, a] of Object.entries(s.arms)) {
    const v = a.verdicts;
    out.push('', `${arm}: ${v.pass} pass, ${v.fail} fail, ${v.inconclusive} inconclusive, ${v.invalid} invalid (n=${a.n}) · cost min ${a.cost.min} median ${a.cost.median} max ${a.cost.max} USD`);
    for (const [id, t] of Object.entries(a.checks)) out.push(`  ${id}: ${t.pass} pass, ${t.fail} fail`);
    for (const f of a.final) out.push(`  [${f.id} ${f.verdict}] ${f.text.replace(/\s+/g, ' ').trim()}`);
  }
  return `${out.join('\n')}\n`;
}
