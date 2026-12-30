// Steps: Claude Code's own commands that the model can run, as steps of the slice cycle. A role (tools.mjs) chooses among the tools a
// person has; a step runs a command every Claude Code has, so there is nothing to choose: one row says in which phase it runs and for
// which slices, and the code-review standard turns the review rows on or off. A new command is one more row. See docs/how-it-works.md#steps.
// Whether each step ran is read from `.sddpp/uses.jsonl` at the close, like the tools: no rule makes a step mandatory, and a step that
// was skipped is a deviation the audit says in words.

import { byPullRequest } from './standards.mjs';

/**
 * What decides whether a step applies to a slice: its type, its screens, the code-review choice (`none` when undecided), whether a
 * component it touches calls a language model (`calls_llm` in the design), whether one has a maturity file (docs/maturity.md), and
 * whether the git standard asks for a pull request per slice.
 */
export function stepFacts(model, slice) {
  const adopted = (model.standards?.data?.standards ?? []).find((s) => s.id === 'code-review' && s.decision === 'adopt');
  const llm = new Set((model.blueprint?.data.components ?? []).filter((c) => c.calls_llm === true).map((c) => c.id));
  const graded = new Set((model.maturity ?? []).map((m) => m.data?.component));
  return { type: slice.type, screens: slice.screens ?? [], review: adopted?.choice ?? 'none', pr: byPullRequest(model.standards?.data?.standards), llm: (slice.components ?? []).some((c) => llm.has(c)),
    graded: (slice.components ?? []).some((c) => graded.has(c)) };
}

// the slice types that add or change behavior; a spike only explores, and a refactor keeps behavior with its tests locked
const ADDS_BEHAVIOR = new Set(['skeleton', 'feature', 'fix']);

export const STEPS = [
  {
    id: 'llm-eval',
    phase: 'build',
    skill: 'claude-api',
    command: '/claude-api build-eval',
    applies: (f) => f.llm && (ADDS_BEHAVIOR.has(f.type) || f.type === 'refactor'),
    why: 'a component of this slice calls a language model: an eval measures those calls, so a prompt change is checked, not guessed; once one exists, /claude-api hillclimb improves against it',
  },
  {
    id: 'simplify',
    phase: 'audit',
    skill: 'simplify',
    command: '/simplify',
    applies: (f) => f.review === 'full' && (ADDS_BEHAVIOR.has(f.type) || f.type === 'refactor'),
    why: 'cleans up the code this slice changed before it is audited; its edits stay inside the slice\'s components',
  },
  {
    id: 'code-review',
    phase: 'audit',
    skill: 'code-review',
    command: '/code-review low',
    applies: (f) => (f.review === 'light' || f.review === 'full') && ADDS_BEHAVIOR.has(f.type),
    why: 'looks for bugs in the slice\'s diff before it closes; what it finds is fixed or recorded as debt',
  },
  {
    id: 'maturity',
    phase: 'audit',
    skill: 'pp-maturity',
    command: '/pp-maturity changed',
    applies: (f) => f.graded && ADDS_BEHAVIOR.has(f.type),
    why: 'a component of this slice has been graded: a reviewer without the project\'s context classifies only the candidates this slice changed, so its level stays true',
  },
  {
    id: 'run',
    phase: 'audit',
    skill: 'run',
    command: '/run',
    applies: (f) => f.screens.length > 0,
    why: 'opens the real app and looks at the screens this slice built, which the tests alone do not show',
  },
  // last, so that its CI sees every commit the steps before it made, and what it fixes is still in the audit
  {
    id: 'pull-request',
    phase: 'audit',
    skill: 'pp-pr',
    command: '/pp-pr',
    applies: (f) => f.pr && f.type !== 'spike',
    why: 'opens the pull request as a draft and gets its CI green before the slice closes, so what CI asks to fix is in the audit',
  },
];

/** The steps that apply to a slice, in the order they run. */
export const stepsFor = (model, slice) => STEPS.filter((s) => s.applies(stepFacts(model, slice)));

/**
 * For each step the slice calls for: `{ id, command, used }`. `used` is true or false by the record of this slice, and null when nothing
 * was recorded for the slice at all (the recorder hook may not have been running), as in toolsAccount.
 */
export function stepsAccount(model, slice, entries) {
  const mine = entries.filter((e) => e.slice === slice.id);
  return stepsFor(model, slice).map((s) => ({
    id: s.id,
    command: s.command,
    used: mine.length ? mine.some((e) => e.kind === 'skill' && (e.name === s.skill || e.name.endsWith(`:${s.skill}`))) : null,
  }));
}
