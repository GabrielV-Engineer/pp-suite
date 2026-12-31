import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { git, isBookkeeping, isOutside, measure } from './gitmeasure.mjs';
import { MUTATORS, measureFiles, testForTool } from './mutators/index.mjs';
import stryker from './mutators/stryker.mjs';
import { isTestPath } from './testpaths.mjs';

/** Code in languages no tool here takes: only the command a project registers can measure it. */
const OTHER_CODE = ['.scala', '.dart', '.ex', '.exs', '.erl', '.clj', '.hs', '.ml', '.fs', '.vb', '.lua', '.zig', '.nim', '.m', '.mm', '.groovy', '.sol', '.jl', '.r', '.pl', '.cr', '.vue', '.svelte'];
/** What the tests missed: what they ran and did not notice, and what they never ran. */
const MISSED = new Set(['Survived', 'NoCoverage']);

/**
 * The hand-written source files the given commits changed and that still exist: what mutation testing
 * should look at. Tests, bookkeeping and generated files are left out by `measure`, and the tools run
 * in the project, so files outside it are left out here. With `any` (a command the project registered), code in any language counts.
 */
export function sliceProductionFiles(root, commits, generated = [], tests = [], { any = false } = {}) {
  const code = new Set([...MUTATORS.flatMap((m) => m.extensions), ...(any ? OTHER_CODE : [])]);
  const files = new Set();
  for (const { sha } of commits) {
    const m = measure(root, String(sha), generated, tests);
    if (!m) continue;
    for (const f of m.files) {
      if (!isOutside(f.path) && !isTestPath(f.path, tests) && code.has(extname(f.path).toLowerCase()) && existsSync(join(root, f.path)) && !testForTool(root, f.path)) files.add(f.path);
    }
  }
  return [...files].sort();
}

/** Reduce a report in the common format (mutation-testing-elements) to a score and the list of mutants the tests missed. */
export function summarize(report) {
  const counts = { killed: 0, timeout: 0, survived: 0, no_coverage: 0 };
  const survivors = [];
  for (const [file, { mutants }] of Object.entries(report.files ?? {})) {
    for (const m of mutants) {
      if (m.status === 'Killed') counts.killed++;
      else if (m.status === 'Timeout') counts.timeout++;
      else if (m.status === 'Survived') counts.survived++;
      else if (m.status === 'NoCoverage') counts.no_coverage++;
      if (MISSED.has(m.status)) survivors.push({ file, line: m.location.start.line, mutator: m.mutatorName, replacement: m.replacement });
    }
  }
  const detected = counts.killed + counts.timeout;
  const judged = detected + counts.survived + counts.no_coverage;
  return { score: judged === 0 ? null : Math.round((detected / judged) * 10000) / 10000, ...counts, survivors };
}

/** Runs Stryker in the project, limited to `files`, and returns its JSON report. It throws when there is none. */
export const strykerRunner = (root, files) => stryker.run(root, files);

/**
 * Mutation-test `files`, each with the tool of its language or all with the registered `command`. With nothing to mutate there is no score,
 * and nothing runs. What could not be measured is in `unknown` (src/mutators/index.mjs), never in the score.
 */
export function runMutation(root, files, runner, options = {}) {
  if (files.length === 0) return { score: null, killed: 0, timeout: 0, survived: 0, no_coverage: 0, survivors: [], files };
  if (runner) return { ...summarize(runner(root, files)), files };
  const { report, unknown, untouched, restored } = measureFiles(root, files, options);
  return { ...summarize(report), files, ...(unknown.length ? { unknown } : {}), ...(untouched.length ? { untouched } : {}), ...(restored ? { restored } : {}) };
}

// The last run stays in git's own folder: it is what the close records, and what says how long the next one may take. It is no record of the
// project, so nothing is written in `.sddpp/` by a run a person asked for to look.
const lastFile = (root) => join(git(root, ['rev-parse', '--absolute-git-dir']).trim(), 'sddpp', 'mutation.json');

export function keepRun(root, run) {
  const file = lastFile(root);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(run)}\n`, { mode: 0o600 });
}

export function lastRun(root) {
  try {
    const run = JSON.parse(readFileSync(lastFile(root), 'utf8'));
    return typeof run?.seconds === 'number' && typeof run?.files === 'number' ? run : null;
  } catch {
    return null;
  }
}

/** The last run, only if it was of this slice and nothing but the project's records changed since: any other says nothing of what closes. */
export function runThatStands(root, id) {
  const run = lastRun(root);
  if (run?.slice !== id || !run.head) return null;
  try {
    const since = git(root, ['diff', '--name-only', '--relative', '-z', run.head, 'HEAD']).split('\0').filter(Boolean);
    return since.every(isBookkeeping) ? run : null;
  } catch {
    return null;
  }
}

/** How long something took, as a person says it. */
export const howLong = (seconds) => (seconds < 90 ? `${Math.max(1, Math.round(seconds))} s` : `${Math.round(seconds / 60)} min`);
