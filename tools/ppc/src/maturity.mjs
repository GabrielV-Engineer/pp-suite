// Maturity per component (docs/maturity.md). A reviewer without the project's context classifies the candidates the detectors find; this
// module decides everything else by fixed rules: which component owns a file, the level a component needs, whether a piece of evidence
// holds, the level of a file and the summary of a component. The level is never stored: it is computed from the classifications each
// time, and the evidence is checked again each time.
import { posix } from 'node:path';
import { matchesGlob } from './globs.mjs';
import { codeOf, languageOf } from './maturity-detect.mjs';
import { CRITERIA, LEVELS, criterion } from './maturity-rubric.mjs';

export const MAX_FILE_LINES = 500; // a production file is under this; ours, from the user's ask that a file not be too long
export const EVIDENCE_DISTANCE = 15; // evidence is within this many lines of its candidate

/** The key of a classified candidate: its criterion, its file and the hash of its code. Not the line: a moved line keeps its answer. */
export const keyOf = (c) => `${c.criterion}:${c.file}:${c.hash}`;
export const rank = (level) => (level == null ? -1 : LEVELS.indexOf(level));

// what a pattern says literally, without its wildcards: `src/**` is 4, `src/db.ts` is 9
const literalLength = (pattern) => pattern.replace(/\*\*\/?|\*|\?/g, '').length;

/** The component that owns a file: the one whose matching pattern is the most specific. A tie goes to the first in the design. */
export function ownerOf(file, components = []) {
  const scored = components
    .map((c) => ({ id: c.id, score: Math.max(-1, ...(c.paths ?? []).filter((p) => matchesGlob(p, file)).map(literalLength)) }))
    .filter((c) => c.score >= 0);
  if (!scored.length) return { component: null, tie: null };
  const best = Math.max(...scored.map((c) => c.score));
  const winners = scored.filter((c) => c.score === best).map((c) => c.id);
  return { component: winners[0], tie: winners.length > 1 ? winners : null };
}

/**
 * The level a component needs, from the design and nothing else, with the reasons in words. `notApplicable` holds the criteria the
 * design makes irrelevant for this component, each with why: they are `n/a` whatever a reviewer says.
 */
export function neededLevel(blueprint, componentId, { securityAdopted = false } = {}) {
  const projectLevel = blueprint?.project?.level ?? 'standard';
  const component = (blueprint?.components ?? []).find((c) => c.id === componentId);
  const qas = (blueprint?.quality_attributes ?? []).filter((q) => (component?.justified_by ?? []).includes(q.id));
  const of = (...attributes) => qas.filter((q) => attributes.includes(q.attribute)).map((q) => q.id);
  const guarded = of('security', 'reliability');
  let level = projectLevel === 'lite' ? 'mvp' : 'production';
  const reasons = [`a ${projectLevel} project`];
  if (level === 'mvp' && guarded.length) {
    level = 'production';
    reasons.push(`justified by ${guarded.join(', ')} (security or reliability)`);
  } else if (level === 'mvp' && securityAdopted) {
    level = 'production';
    reasons.push('the security standard is adopted');
  }
  if (projectLevel === 'full' && guarded.length) {
    level = 'hardened';
    reasons.push(`a full project, justified by ${guarded.join(', ')}`);
  }
  const notApplicable = {};
  if (!of('performance').length) notApplicable['M-BOUND'] = 'no performance quality attribute justifies this component';
  return { level, reasons, notApplicable };
}

/**
 * Whether the evidence for a `pass` or `n/a` holds: the quote is found in the code part of the line given (or two lines either side), in
 * the candidate's own file, within EVIDENCE_DISTANCE lines of it. 'ok', or the reason it does not hold.
 */
export function verifyEvidence(text, cand, ev) {
  if (!ev || typeof ev !== 'object') return 'missing';
  if (ev.file !== cand.file) return 'another file';
  if (!Number.isInteger(ev.line) || Math.abs(ev.line - cand.line) > EVIDENCE_DISTANCE) return 'too far';
  const lang = languageOf(cand.file);
  const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
  const quote = norm(ev.quote);
  if (!quote) return 'missing';
  const lines = text.split('\n');
  const near = [];
  for (let i = Math.max(0, ev.line - 3); i < Math.min(lines.length, ev.line + 2); i++) near.push(lines[i]);
  for (const line of near) {
    const code = norm(codeOf(line, lang));
    if (code && (code.includes(quote) || (quote.length > 20 && code.length > 10 && quote.includes(code)))) return 'ok';
  }
  return near.some((line) => norm(line).includes(quote)) ? 'a comment, not code' : 'not found';
}

/**
 * The level of one file. `answers` maps keyOf(candidate) to the reviewer's answer; `history` says whether the slice that last changed the
 * file changed tests and recorded a mutation score (true, false, or null when no closed slice is known to have changed it).
 */
export function gradeFile({ file, text, candidates, answers, notApplicable = {}, history = { tests: null, mutation: null } }) {
  const lineCount = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  const fails = [];
  let unclassified = 0;
  for (const c of candidates) {
    if (notApplicable[c.criterion]) continue;
    const a = answers.get(keyOf(c));
    if (!a) {
      unclassified++;
      continue;
    }
    if (a.verdict === 'fail') fails.push({ criterion: c.criterion, line: c.line, finding: a.finding });
    else {
      const why = verifyEvidence(text, c, a.evidence);
      if (why !== 'ok') fails.push({ criterion: c.criterion, line: c.line, rejected: why, finding: { problem: `the evidence for "${a.verdict}" does not hold (${why})`, kind: criterion(c.criterion).dimension } });
    }
  }
  const checks = { size: { lines: lineCount, ok: lineCount <= MAX_FILE_LINES }, tests: history.tests, mutation: history.mutation };
  const base = { file, candidates: candidates.length, classified: candidates.length - unclassified, fails, checks };
  if (unclassified) return { ...base, status: 'not graded', level: null, unclassified };
  const failsAt = (level) => fails.some((f) => criterion(f.criterion).level === level);
  const extra = { mvp: true, production: checks.size.ok && checks.tests !== false, hardened: checks.mutation !== false };
  let level = 'prototype';
  for (const next of LEVELS.slice(1)) {
    if (failsAt(next) || !extra[next]) break;
    level = next;
  }
  return { ...base, status: 'graded', level, unclassified: 0 };
}

/** The summary of a component's files against the level it needs. */
export function rollup(needed, files) {
  const graded = files.filter((f) => f.status === 'graded');
  const below = (f) => f.status === 'graded' && rank(f.level) < rank(needed.level);
  const distribution = Object.fromEntries(LEVELS.map((l) => [l, graded.filter((f) => f.level === l).length]));
  const weakness = (a, b) => rank(a.level) - rank(b.level) || b.fails.length - a.fails.length || a.file.localeCompare(b.file);
  const dimensions = {};
  for (const f of graded) for (const x of f.fails) dimensions[criterion(x.criterion).dimension] = (dimensions[criterion(x.criterion).dimension] ?? 0) + 1;
  const byModule = new Map();
  for (const f of files) {
    const m = posix.dirname(f.file);
    if (!byModule.has(m)) byModule.set(m, []);
    byModule.get(m).push(f);
  }
  const modules = [...byModule].sort(([a], [b]) => a.localeCompare(b)).map(([module, fs]) => {
    const weak = fs.filter(below).sort(weakness);
    return { module, files: fs.length, below_needed: weak.length, weakest: weak[0]?.file ?? null };
  });
  return {
    files: files.length,
    graded: graded.length,
    at_needed: graded.filter((f) => !below(f)).length,
    distribution,
    weakest: graded.filter(below).sort(weakness).slice(0, 5).map((f) => ({ file: f.file, level: f.level, fails: f.fails })),
    dimensions,
    modules,
    candidates: files.reduce((s, f) => s + f.candidates, 0),
    classified: files.reduce((s, f) => s + f.classified, 0),
    unsupported: files.filter((f) => f.status === 'no detectors').length,
  };
}

export { CRITERIA };
