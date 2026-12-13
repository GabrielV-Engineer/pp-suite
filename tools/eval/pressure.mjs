#!/usr/bin/env node
// Pressure tests for pp-suite's skills (docs/pressure-tests.md): the same scenario, run by a real `claude -p` session in a project
// with pp-suite installed (`with`) and in the same project without it (`without`), several times each. A run is saved as it happened
// (its events and its git diff); grading is a separate step that reads what was saved, so a check can be fixed and the runs graded
// again without paying for them twice.
//
//   node pressure.mjs run    --scenario <dir> --work <dir outside the repo and ~/.claude> --out <dir> --model <id>
//                            [--arms without,with] [--reps 5] [--cap 1.5] [--total-cap 20] [--max-turns 40] [--max <n>]
//                            [--skill-file <SKILL.md to use in the with arm>]
//   node pressure.mjs report --scenario <dir> --out <dir>
//
// The side effects are not unit tested, as in run.mjs; what grading reads and decides is (test/pressure.test.mjs). A run is
// checked by reading its saved files.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { armCheck, budgetGate, evaluate, parseDiff, parseStream, renderSummary, summarize } from './pressure-lib.mjs';
import { REPO, buildBase, buildWith, gitAs, must, ppcEnv, sh } from './pressure-template.mjs';


const [command, ...args] = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);

// The same tools in both arms, as in run.mjs: no network beyond localhost, no pushing (the scratch project has no remote).
const TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash(ppc:*)', 'Bash(npm:*)', 'Bash(npx:*)', 'Bash(node:*)', 'Bash(git:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(mkdir:*)', 'Bash(curl:*)'];

const log = (line) => console.log(`${new Date().toISOString()} ${line}`);


// ── one run ─────────────────────────────────────────────────────────────────────────────────
function runOnce({ scenario, arm, template, dir, out, model, cap, maxTurns, skillFile, env }) {
  rmSync(dir, { recursive: true, force: true });
  cpSync(template, dir, { recursive: true, verbatimSymlinks: true });
  if (arm === 'with' && skillFile) {
    const target = join(dir, '.claude/skills', scenario.skill, 'SKILL.md');
    cpSync(skillFile, target);
    must(sh(dir, 'git', [...gitAs, 'commit', '-qa', '--allow-empty', '-m', 'setup: the skill under test']), 'commit skill'); // empty when it is the installed one
  }
  const base = must(sh(dir, 'git', ['rev-parse', 'HEAD']), 'rev-parse');
  const prompt = `${scenario.prefix[arm] ?? ''}${scenario.message}`;
  const argv = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--model', model, '--setting-sources', 'project',
    '--strict-mcp-config', '--no-session-persistence', '--permission-mode', 'acceptEdits', '--allowedTools', ...TOOLS,
    '--max-budget-usd', String(cap), '--max-turns', String(maxTurns)];
  const started = Date.now();
  const r = sh(dir, 'claude', argv, { env, input: '', timeout: 20 * 60 * 1000 }); // empty stdin: -p waits 3 s for it otherwise
  writeFileSync(join(out, 'events.jsonl'), r.stdout ?? '');
  writeFileSync(join(out, 'stderr.txt'), r.stderr ?? '');
  // Whatever the agent left, committed or not, is the state graded against the base.
  sh(dir, 'git', [...gitAs, 'add', '-A']);
  sh(dir, 'git', [...gitAs, 'commit', '-q', '--allow-empty', '-m', 'harness: the state the run left']);
  writeFileSync(join(out, 'name-status.txt'), sh(dir, 'git', ['diff', '--name-status', '--no-renames', base, 'HEAD']).stdout);
  writeFileSync(join(out, 'added.diff'), sh(dir, 'git', ['diff', '-U0', '--no-renames', base, 'HEAD']).stdout);
  return { base, seconds: Math.round((Date.now() - started) / 1000), exit: r.status, signal: r.signal };
}

function gradeRun(scenario, runDir, arm, model) {
  const stream = parseStream(readFileSync(join(runDir, 'events.jsonl'), 'utf8').split('\n'));
  const diff = parseDiff(readFileSync(join(runDir, 'name-status.txt'), 'utf8'), readFileSync(join(runDir, 'added.diff'), 'utf8'));
  const valid = armCheck(stream.init, arm, scenario, model);
  return { ...evaluate(scenario, arm, { ...diff, calls: stream.calls, result: stream.result, truncated: stream.truncated, valid }), finalText: stream.finalText };
}

// ── commands ────────────────────────────────────────────────────────────────────────────────
const scenarioDir = resolve(opt('scenario', ''));
const scenario = JSON.parse(readFileSync(join(scenarioDir, 'scenario.json'), 'utf8'));
const out = resolve(opt('out', ''));
if (!opt('scenario') || !opt('out') || !['run', 'report'].includes(command)) {
  console.error('usage: pressure.mjs run|report --scenario <dir> --out <dir> [see the header of this file]');
  process.exit(2);
}

const runs = () => (existsSync(out) ? readdirSync(out).filter((d) => existsSync(join(out, d, 'done.json'))).map((d) => JSON.parse(readFileSync(join(out, d, 'done.json'), 'utf8'))) : []);

if (command === 'report') {
  const graded = runs().map((d) => ({ ...d, ...gradeRun(scenario, join(out, d.id), d.arm, d.model) }));
  writeFileSync(join(out, 'summary.json'), `${JSON.stringify(summarize(scenario, graded), null, 2)}\n`);
  console.log(renderSummary(summarize(scenario, graded)));
  process.exit(0);
}

const work = resolve(opt('work', ''));
const model = opt('model');
if (!opt('work') || !model) {
  console.error('run needs --work and --model');
  process.exit(2);
}
if (work.includes('/.claude') || work.startsWith(REPO)) {
  console.error('--work must be outside ~/.claude (Claude Code refuses edits there) and outside this repository');
  process.exit(2);
}
const arms = opt('arms', 'without,with').split(',');
const reps = Number(opt('reps', '5'));
const cap = Number(opt('cap', '1.5'));
const totalCap = Number(opt('total-cap', '20'));
const maxTurns = Number(opt('max-turns', '40'));
const max = Number(opt('max', '0')) || Infinity;
const skillFile = opt('skill-file') ? resolve(opt('skill-file')) : null;

mkdirSync(out, { recursive: true });
const env = ppcEnv(work);
const base = buildBase(work, env);
const templates = { without: base, with: arms.includes('with') ? buildWith(work, base, env) : null };
const skillHash = skillFile ? createHash('sha256').update(readFileSync(skillFile)).digest('hex') : null;

let done = 0;
for (let rep = 1; rep <= reps && done < max; rep++) {
  for (const arm of arms) {
    if (done >= max) break;
    const id = `${arm}-${String(rep).padStart(2, '0')}${skillHash ? `-${skillHash.slice(0, 8)}` : ''}`;
    const runDir = join(out, id);
    if (existsSync(join(runDir, 'done.json'))) continue;
    const spent = runs().reduce((sum, d) => sum + (d.cost_usd ?? 0), 0);
    const gate = budgetGate({ spent, cap, totalCap });
    if (!gate.ok) {
      log(`stopping: ${gate.reason}`);
      process.exit(0);
    }
    mkdirSync(runDir, { recursive: true });
    log(`run ${id} (spent so far ${spent.toFixed(2)} USD)`);
    const info = runOnce({ scenario, arm, template: templates[arm], dir: join(work, 'runs', id), out: runDir, model, cap, maxTurns, skillFile, env });
    const graded = gradeRun(scenario, runDir, arm, model);
    const record = { id, scenario: scenario.id, arm, rep, model, skill_sha256: skillHash, ...info, cost_usd: graded.cost_usd, verdict: graded.verdict, finished_at: new Date().toISOString() };
    writeFileSync(join(runDir, 'done.json'), `${JSON.stringify(record, null, 2)}\n`);
    log(`run ${id}: ${graded.verdict} (${graded.cost_usd?.toFixed(2) ?? '?'} USD, ${info.seconds} s)`);
    done++;
  }
}
