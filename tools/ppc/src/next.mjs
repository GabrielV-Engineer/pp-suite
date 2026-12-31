// What to do next, and where the project stands. Pure functions over the loaded model (and the commit
// subjects of git history), so they are tested without a repository; cli.mjs feeds them.
//
// The aim: a person who comes back to the project after an hour or a month is told, without reading anything,
// whose turn it is and which command to run.

import { stateWords } from './worktrees.mjs';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { modeOf, testPolicy, screenApproved, redrawFirst, touchesDebt, PAYERS } from './policy.mjs';
import { askFor } from './decisions.mjs';
import { toSettle } from './autonomy.mjs';
import { ASKED, TRIGGERS, byPullRequest, sliceBranch, triggerFired } from './standards.mjs';
import { TRIGGERS as TOOL_TRIGGERS, undecidedRoles, dueRoles } from './tools.mjs';
import { mutationDue, setupDue } from './mutationchoice.mjs';
import { pendingGlances } from './glance.mjs';
import { openReviews, pendingReviews } from './review.mjs';
import { pendingOutside } from './guide.mjs';
import { stepsFor } from './steps.mjs';

const RED = '/pp-red';
const GREEN = '/pp-green';
const BUILD = '/pp-build';
const REFACTOR = '/pp-refactor';
const AUDIT = '/pp-audit';
const SLICES = '/pp-plan';
const HANDOFF = '/pp-design';

// Installed means the extension that provides the hand-off is there, so the advice below can be followed.
const INSTALLED = '.specify/extensions/architect-pp/extension.yml';

const unfinished = (s, byId) => (s.depends_on ?? []).filter((d) => byId.get(d)?.status !== 'done');
const committed = (subjects, kind, id) => subjects.some((line) => line.startsWith(`${kind}(${id})`));
// the day a complete capability's last slice closed: how long its review has waited
const capabilityClosedOn = (model, cap) => model.slices.map((s) => s.data).filter((s) => s.capability === cap && s.closed_on).map((s) => String(s.closed_on)).sort().at(-1);

// The inbox (found in the first real project): what waits for a person's look and holds nothing up. `ppc next` says it in one line
// and `ppc inbox` lists it, so it does not bury the decisions that do hold the work up.
const INBOX_WORDS = { glance: ['glance', 'glances'], review: ['review', 'reviews'], outside: ['outside test', 'outside tests'], tools: ['tool decision', 'tool decisions'], tool: ['tool decision', 'tool decisions'], smalldebt: ['question about small debt', 'questions about small debt'] };

/** The inbox items of a next step, oldest first (an item with no date last, in the order it came). */
export const inboxOf = (next) => next.waiting.filter((a) => a.inbox).map((a, i) => [a, i])
  .sort(([a, i], [b, j]) => (a.since && b.since ? a.since.localeCompare(b.since) : a.since ? -1 : b.since ? 1 : 0) || i - j).map(([a]) => a);

/** "7 glances, 1 review": how many of each kind, in the order the kinds first appear. */
export function inboxSummary(items) {
  const counts = new Map();
  for (const a of items) {
    const words = INBOX_WORDS[a.decision.type];
    counts.set(words, (counts.get(words) ?? 0) + 1);
  }
  return [...counts].map(([[one, many], n]) => `${n} ${n === 1 ? one : many}`).join(', ');
}

function inProgressActions(s, subjects, facts, blueprint) {
  const id = s.id;
  const head = `${id} "${s.title}" is in progress, ${s.phase} phase.`;
  if (s.type === 'spike') {
    return { headline: head, actions: [{ who: 'agent', what: 'Explore, then record what was learned', command: `ppc finish ${id} --audit <file.json>` }] };
  }
  if (s.phase === 'build') {
    if (!committed(subjects, 'build', id)) {
      return { headline: head, actions: [{ who: 'agent', what: 'Build the slice: tests and code together, in small commits', command: BUILD }] };
    }
    // A first commit that only adds dependencies is not a finished build: when tests are required and none of the slice's build
    // commits holds one, the slice is still being built (it was paused by a change request, or the agent stopped early).
    if (testPolicy(blueprint, s) === 'required' && facts?.buildsWithoutTests?.has(id)) {
      return { headline: head, actions: [{ who: 'agent', what: 'Keep building: none of its commits holds a test yet, and this slice needs tests. When it is complete, audit it (record debt and deviations, and close)', command: BUILD }] };
    }
    return { headline: head, actions: [{ who: 'agent', what: 'Record debt and deviations, and close the slice', command: AUDIT }] };
  }
  // the tests a person sent back or reopened: the commits from before are not the ones they asked for
  const changed = facts?.changedTests?.id === id ? facts.changedTests : undefined;
  if (s.phase === 'red') {
    if (changed && !changed.redone) {
      return { headline: head, actions: [{ who: 'agent', what: `Change the tests as the person asked ("${changed.reason}"), and commit them`, command: RED }] };
    }
    if (!committed(subjects, 'red', id)) {
      return { headline: head, actions: [{ who: 'agent', what: 'Write the failing tests, one per acceptance criterion, and commit them', command: RED }] };
    }
    if (facts?.looseRed?.id === id) {
      return { headline: head, actions: [{ who: 'agent', what: `Finish the tests: ${facts.looseRed.files.slice(0, 5).join(', ')} ${facts.looseRed.files.length === 1 ? 'has' : 'have'} no commit. Commit what belongs to them, and remove what does not`, command: RED }] };
    }
    return {
      headline: head,
      actions: [{ who: 'human', what: 'Read the committed tests. They are the specification; approve them only if they say what you want', command: 'ppc approve', decision: { type: 'red', id } }],
    };
  }
  if (s.phase === 'green') {
    if (changed && !changed.rebuilt) {
      return { headline: head, actions: [{ who: 'agent', what: 'The tests changed and were approved again: write the least code that passes them', command: GREEN }] };
    }
    if (!committed(subjects, 'green', id)) {
      return { headline: head, actions: [{ who: 'agent', what: 'Write the least code that passes the approved tests', command: GREEN }] };
    }
    return {
      headline: head,
      actions: [
        { who: 'agent', what: 'Record debt and deviations, and close the slice', command: AUDIT },
        { who: 'anyone', optional: true, what: 'Clean up the structure first, with the tests still locked', command: 'ppc refactor' },
      ],
    };
  }
  // refactor phase: a refactor slice starts here, a work slice enters it from green
  if (!committed(subjects, 'refactor', id)) {
    return { headline: head, actions: [{ who: 'agent', what: 'Improve the structure without changing behavior, then audit', command: REFACTOR }] };
  }
  return { headline: head, actions: [{ who: 'agent', what: 'Record debt and deviations, and close the slice', command: AUDIT }] };
}

/**
 * The next step. `subjects` are the commit subjects of the history, newest first or in any order.
 * `errors` are the contract errors from the validator; while there are any, fixing them is the next step.
 * `facts` come from git beyond the subjects (see `buildFacts`); without them the subjects alone decide.
 */
// A panel answer is good for this long: the guard (sddpp-guard, ledger.py, TTL_SECONDS) accepts it only within it.
export const ANSWER_TTL_SECONDS = 30 * 60;

/** "Not yet" to a proposed debt is not asked again for this long: asked at every /pp, it was 8 of 34 questions (docs/incident-cycle-trial.md). */
export const PUT_OFF_SECONDS = 24 * 60 * 60;

/** The proposed debt the person put off less than a day ago: named, with what waiting costs, and not asked. */
function putOffOf(model, { putOff = {}, now = Date.now() / 1000 } = {}) {
  return model.debt.flatMap((d) => d.data.entries)
    .filter((e) => e.status === 'proposed' && now - (putOff[e.id] ?? -Infinity) < PUT_OFF_SECONDS)
    .map((e) => ({ id: e.id, title: e.title, cost: e.cost_of_delay?.level ?? null, until: putOff[e.id] + PUT_OFF_SECONDS }));
}

/** A command as the answer ledger stores it: its words, quotes removed, without the name `--by` supplies. */
export function normalizeCommand(command) {
  const words = [...String(command).matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i] === '--by') i++;
    else if (!words[i].startsWith('--by=')) out.push(words[i]);
  }
  return out.join(' ');
}

/** The panel answers (unused, from the ledger) that chose a decision still waiting: the person decided, nothing ran it. */
function answeredOf(model, steps, { answers = [], now = Date.now() / 1000 } = {}) {
  const byCommand = new Map();
  for (const action of [...steps.actions, ...steps.waiting, ...steps.changes]) {
    const decision = action.decision;
    if (!decision) continue;
    let question = null;
    try {
      question = askFor(model, decision.id ?? decision.type);
    } catch {
      // a question ppc cannot write here: no answer can match it
    }
    for (const option of question?.questions[0].options ?? []) {
      const command = option.label.split(' — ').slice(1).join(' — ');
      if (command) byCommand.set(normalizeCommand(command), decision);
    }
  }
  return answers
    .filter((a) => byCommand.has(a.command))
    .map((a) => ({ decision: byCommand.get(a.command), command: a.command, label: a.label, at: a.at, fresh: now - a.at <= ANSWER_TTL_SECONDS }));
}

// The block of project rules in CLAUDE.md, when it is behind the files it is generated from (`constitutionState`): rewriting it takes no
// time, and every step after it reads those rules, so it goes first, before any decision that waits.
const CONSTITUTION = {
  stale: 'CLAUDE.md does not match the design, the standards or this pp-suite: rewrite the project rules (anything written by hand between the markers is replaced)',
  missing: 'CLAUDE.md has no project rules block: write it',
};

/**
 * With a list the person handed over (docs/autonomy-plan.md), what comes next is its next slice, or the look it stopped for: in place of asking
 * for a slice or of nothing at all, and never of what has to be settled first.
 */
function delegatedSteps(model, steps, now, run) {
  const first = steps.actions[0];
  if (!now || (first && first.decision?.type !== 'slice' && !/^ppc start /.test(first.command))) return null;
  if (now.main) return { headline: `This slice starts without asking you, once you look at what is built: ${now.why}.`, actions: [{ who: 'human', what: `Look at it and say whether to go on, in the chat of the main folder (${now.main}); then come back here`, command: '/pp' }] };
  if (now.state === 'stopped') return { headline: `It stopped, and nothing more is built until you look: ${now.why}.`, actions: [{ who: 'human', what: 'Look at what was built, and say whether to go on', command: 'ppc ask delegate', decision: { type: 'delegate' } }] };
  if (now.state === 'building' && run) return { headline: 'The slices you handed over go on without asking you, each in a folder and a chat of its own.', actions: [{ who: 'agent', what: 'Launch the chats that can go, and join what is closed', command: run }] };
  if (!now.next) return null;
  const s = model.slices.find((e) => e.data.id === now.next).data;
  return { headline: `${s.id} "${s.title}" is next, and you let it start without being asked.`, actions: [{ who: 'agent', what: 'Start it', command: `ppc start ${s.id}` }] };
}

export function nextSteps(model, subjects, errors = [], facts = {}) {
  const put_off = putOffOf(model, facts);
  const all = stepsOf(model, subjects, errors, facts);
  const found = { ...all, waiting: all.waiting.filter((a) => !put_off.some((x) => x.id === a.decision?.id)) };
  const steps = CONSTITUTION[facts.constitution] ? { ...found, actions: [{ who: 'agent', what: CONSTITUTION[facts.constitution], command: 'ppc constitution' }, ...found.actions] } : found;
  const open = model.slices.map((e) => e.data).find((s) => s.status === 'in_progress');
  const own = delegatedSteps(model, steps, facts.delegated, facts.parallel?.run);
  if (own) Object.assign(steps, own);
  const elsewhere = model.slices.map((e) => e.data).filter((s) => s.status !== 'done' && facts.elsewhere?.has(s.id)).map((s) => ({ slice: s.id, status: facts.elsewhere.get(s.id).status, folder: facts.elsewhere.get(s.id).folder }));
  return { ...steps, ...(elsewhere.length ? { elsewhere } : {}), ...(facts.delegated ? { delegated: facts.delegated } : {}), ...(facts.parallel ? { parallel: facts.parallel } : {}), ...(facts.release ? { deploy: facts.release } : {}), ...(facts.incidents ? { incidents: facts.incidents } : {}), put_off, answered: answeredOf(model, steps, facts), suggest: suggestionsOf(model, subjects), steps: open ? stepsFor(model, open) : [] };
}

/**
 * Claude Code commands only the person can type, suggested when the project's state says they help. They are never in
 * `actions`: `/pp` runs those, and a command there that starts with "/" would be taken for a skill.
 */
function suggestionsOf(model, subjects) {
  const out = [];
  const slices = model.slices.map((s) => s.data);
  // A slice was just closed: its record is in `.sddpp/` and git, so a fresh conversation loses nothing and carries less.
  // The close itself, or the merge that brought it to the main branch: `merge(SL-…): …`, git's own subject, or GitHub's for a pull request.
  const closing = /^chore\((SL-\d+)\): close slice|^merge\((SL-\d+)\):|^Merge .*\bslice\/(SL-\d+)\b/.exec(subjects[0] ?? '');
  const justClosed = closing?.slice(1).find(Boolean);
  if (justClosed && slices.find((s) => s.id === justClosed)?.status === 'done' && !slices.some((s) => s.status === 'in_progress')) {
    out.push({ command: '/clear', why: `${justClosed} is closed and recorded; a fresh conversation starts from \`ppc next\` with less to carry` });
  }
  return out;
}

function stepsOf(model, subjects, errors, facts) {
  const slices = model.slices.map((s) => s.data).sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(slices.map((s) => [s.id, s]));
  const live = slices.filter((s) => s.status !== 'dropped');

  const waiting = model.debt.flatMap((d) => d.data.entries)
    .filter((e) => e.status === 'proposed')
    .map((e) => ({ who: 'human', what: `Decide on proposed debt ${e.id}: ${e.title}`, command: `ppc approve ${e.id}`, decision: { type: 'debt', id: e.id } }));
  // Debt a closed slice did not pay, which no slice is to pay now (rule W09): the person ties it to a slice again
  const entries = new Map(model.debt.flatMap((d) => d.data.entries).map((e) => [e.id, e]));
  const leftUnpaid = new Map();
  for (const s of slices) for (const u of s.audit?.debt_unpaid ?? []) leftUnpaid.set(u.id, s.id);
  for (const [id, by] of leftUnpaid) {
    const e = entries.get(id);
    if (e?.status === 'open' && !e.paid_by) waiting.push({ who: 'human', what: `${by} closed without paying ${id}: ${e.title}. Choose the next slice that touches ${e.component} to pay it`, command: `ppc ask ${id} --pay-in <slice>` });
  }
  // Debt that costs something to wait for, open and tied to no slice, with no slice still to be built that could pay it: `--pay-in` has
  // nothing to name, so it would be forgotten (found in the first real project: the findings of a review). One item for all of them.
  // What a closed slice left unpaid has its own item above.
  const payers = live.filter((s) => PAYERS.includes(s.type) && ['planned', 'ready'].includes(s.status));
  const stranded = [...entries.values()].filter((e) => e.status === 'open' && !e.paid_by && !leftUnpaid.has(e.id) && ['medium', 'high'].includes(e.cost_of_delay?.level) && !payers.some((s) => touchesDebt(s, e)));
  if (slices.length && stranded.length) {
    const where = [...new Set(stranded.map((e) => e.component))].join(', ');
    waiting.push({ who: 'agent', what: `${stranded.length === 1 ? `${stranded[0].id} (${stranded[0].title}) is open` : `${stranded.length} debt entries are open (${stranded.map((e) => e.id).join(', ')})`} in ${where}, and no slice still to be built touches ${stranded.length === 1 ? 'that component' : 'those components'}, so nothing could pay ${stranded.length === 1 ? 'it' : 'them'}: plan a slice for ${stranded.length === 1 ? 'it' : 'them'}; it holds nothing up`, command: `/pp-plan ${stranded.map((e) => e.id).join(',')}` });
  }
  // Maturity (docs/maturity.md): once the project grades any component, the ones not graded yet. Read from the files under .sddpp/maturity/
  // only, never from the code, since this runs at every session start; the audit step /pp-maturity changed keeps the graded ones current.
  if (model.maturity?.length) {
    const graded = new Set(model.maturity.map((m) => m.data?.component));
    const left = (model.blueprint?.data.components ?? []).map((c) => c.id).filter((id) => !graded.has(id));
    if (left.length) waiting.push({ who: 'agent', what: `${left.length === 1 ? `${left[0]} is` : `${left.length} components are`} not graded yet${left.length === 1 ? '' : ` (${left.join(', ')})`}: a reviewer without the project's context classifies its checklist candidates, one component at a time; it holds nothing up`, command: `/pp-maturity ${left[0]}` });
  }
  // The interface (F-U1): with a frontend, the screens are designed and their mockups approved before slices are built to them
  const hasFrontend = model.blueprint?.data.components?.some((c) => c.kind === 'frontend');
  const unapprovedScreens = (Array.isArray(model.ui?.data?.screens) ? model.ui.data.screens : []).filter((s) => !screenApproved(model, s));
  const screenDecision = (s) => ({ who: 'human', what: `Approve the mockup of ${s.id} "${s.name}" as the reference the slices build to (\`ppc show ${s.id}\`)`, command: `ppc approve ${s.id}`, decision: { type: 'screen', id: s.id } });
  const designUi = { who: 'agent', what: 'Design the interface with the person: screens, navigation, states, visual system, and the mockups they approve', command: '/pp-design ui' };
  if (slices.length) {
    if (hasFrontend && !model.ui) waiting.push({ ...designUi, what: `${designUi.what} (rule U01; the slices go on meanwhile)` });
    waiting.push(...unapprovedScreens.map(screenDecision));
  }
  // Standards (docs/standards.md): undecided ones, and deferred ones whose trigger happened. Never a blocker: before planning they
  // are a step, and once slices exist they wait beside the work.
  const chosen = model.standards?.data?.standards ?? [];
  const undecidedStandards = ASKED.filter((s) => !chosen.some((x) => x.id === s.id && x.decision !== 'pending'));
  const decideStandards = { who: 'human', what: `Decide how this project handles ${undecidedStandards.map((s) => s.id).join(', ')} (\`ppc standards\` shows them and what is recommended); one answer can take every recommendation, and later is always an answer`, command: 'ppc decide-standard --accept-recommended', decision: { type: 'standards', id: 'standards' } };
  const dueAgain = chosen
    .filter((x) => x.decision === 'later' && triggerFired(x.trigger, model.blueprint?.data, model.facts ?? {}))
    .map((x) => ({ who: 'human', what: `The ${x.id} standard waited until ${TRIGGERS[x.trigger]}, and that has happened: decide it again`, command: `ppc decide-standard ${x.id} ...`, decision: { type: 'standard', id: x.id } }));
  if (slices.length) waiting.push(...(undecidedStandards.length ? [decideStandards] : []), ...dueAgain);
  // Mutation testing (docs/mutation-testing.md): asked once a high-risk slice is ahead, and set up after the yes. Never a blocker.
  const risky = mutationDue(model);
  if (risky) waiting.push({ who: 'human', what: `${risky.id} "${risky.title}" is high risk: decide whether this project checks that its tests would notice a fault (mutation testing); it holds nothing up`, command: 'ppc ask mutation', decision: { type: 'standard', id: 'mutation' } });
  const unready = setupDue(model, facts);
  if (unready) waiting.push({ who: 'agent', what: `The person said yes to mutation testing and it has not worked here yet: install and set up the tool before ${unready.id} closes, then see that it works (\`ppc mutation --check\`)`, command: 'ppc mutation --setup' });
  // The tools (docs/tools.md): the roles that slices ahead call for and nobody decided are ONE item, asked in one question (a project with no
  // tools file hears it too: nothing else tells it the feature exists, and "none is needed" is one click). A deferred role whose trigger
  // happened is asked again on its own. Never a blocker.
  if (slices.length) {
    const left = undecidedRoles(model);
    if (left.length) waiting.push({ who: 'human', what: `${left.length === 1 ? 'A role that slices call for has' : `${left.length} roles that slices call for have`} no tool decided (${left.map((x) => x.role.id).join(', ')}): the agent proposes from what you have (\`/pp-tools\`) and you decide ${left.length === 1 ? 'it' : 'them all'} in one question, or say none is needed; it holds nothing up`, command: 'ppc ask tools', decision: { type: 'tools', id: 'tools' }, inbox: true, roles: left.map((x) => x.role.id) });
    waiting.push(...dueRoles(model).map((role) => ({ who: 'human', what: `The ${role.id} tool waited until ${TOOL_TRIGGERS[model.tools.data.tools.find((e) => e.role === role.id).trigger]}, and that has happened: decide it again (\`ppc tools\` shows them); it holds nothing up`, command: `ppc ask ${role.id}`, decision: { type: 'tool', id: role.id }, inbox: true })));
  }
  // The glance (docs/standards.md, "Experience"): a closed slice nobody has looked at is the person's turn, beside the work. Never a blocker.
  // The review of the whole (docs/standards.md, "Experience"): a complete capability is the person's turn to choose how; an open one is the agent's. Neither blocks.
  waiting.push(...pendingReviews(model).map((c) => ({ who: 'human', what: `${c.id} "${c.name}" is complete: review it as a whole, against the rubric, and choose how it is done (\`ppc show ${c.id}\`); it holds nothing up`, command: `ppc review ${c.id} --mode guide|explain|delegate`, decision: { type: 'review', id: c.id }, inbox: true, since: capabilityClosedOn(model, c.id) })));
  waiting.push(...pendingOutside(model).map((r) => ({ who: 'human', what: `${r.id} is reviewed: have someone other than you try it, or skip it (\`ppc show ${r.id}\` has the guide); it holds nothing up`, command: `ppc outside ${r.id}`, decision: { type: 'outside', id: r.id }, inbox: true, since: r.closed_on ? String(r.closed_on) : undefined })));
  waiting.push(...openReviews(model).map((r) => ({ who: 'agent', what: `Carry out review ${r.id} (${r.mode} mode): answer the rubric and propose each finding as debt`, command: `/pp-experience ${r.id}` })));
  // small debt that a list of slices wrote down without asking: one item for all of it, once the list is not building
  const small = toSettle(model);
  if (small.length) waiting.push({ who: 'human', what: `${small.length} small debt${small.length === 1 ? ' was' : 's were'} written down without asking you (${small.map((e) => e.id).join(', ')}): leave ${small.length === 1 ? 'it' : 'them'} on the list or say which slice pays; it holds nothing up`, command: 'ppc ask small-debt', decision: { type: 'smalldebt', id: 'small-debt' }, inbox: true, since: small.map((e) => String(e.created)).sort()[0] });
  waiting.push(...pendingGlances(model).map((s) => ({ who: 'human', what: `Look at what ${s.id} "${s.title}" built, as a user would meet it, and say so (\`ppc show ${s.id}\`); it holds nothing up`, command: `ppc glance ${s.id}`, decision: { type: 'glance', id: s.id }, inbox: true, since: String(s.closed_on) })));

  const blocked = live
    .filter((s) => ['planned', 'ready'].includes(s.status) && unfinished(s, byId).length)
    .map((s) => ({ slice: s.id, waits_for: unfinished(s, byId) }));

  // Design changes: what a person must decide, what Architect.PP must revise, and what is stale afterwards.
  const crs = model.changeRequests.map((c) => c.data).sort((a, b) => a.id.localeCompare(b.id));
  const changeAction = (c) => (c.status === 'open'
    ? { who: 'human', what: `Decide on change request ${c.id}: ${c.title} (raised by ${c.raised_by})`, command: `ppc decide-change ${c.id} --accept|--reject`, decision: { type: 'change', id: c.id } }
    : { who: 'agent', what: `Revise the design for ${c.id}: ${c.title}`, command: `/pp-change ${c.id}` });
  const pending = crs.filter((c) => ['open', 'accepted'].includes(c.status));
  const revision = model.blueprint.data.revision;
  const stale = live.filter((s) => s.status !== 'done' && s.blueprint_revision < revision && !facts.elsewhere?.has(s.id));
  const staleNote = stale.length ? [{ who: 'human', what: `${stale.length} slice${stale.length === 1 ? ' was' : 's were'} planned against an older design (now revision ${revision}): ${stale.map((s) => `${s.id} (revision ${s.blueprint_revision})`).join(', ')}. Read what changed (\`ppc show reread\`), then say so`, command: 'ppc reread --all', decision: { type: 'reread' } }] : [];
  const result = (headline, actions, paused) => ({ headline, actions, waiting, blocked, changes: [...pending.filter((c) => c !== paused).map(changeAction), ...staleNote] });

  // Before any slice exists the rule "every capability has a slice" fires for all of them: that is not a fault, it is
  // the next step. Everything else is still an error.
  const unplanned = slices.length === 0;
  const blocking = unplanned ? errors.filter((e) => e.rule !== 'T06') : errors;
  // Once slices exist, a capability with none is the next step too, not a fault to hunt down: a design change that added capabilities
  // (found in the first real project, CR-0021) leaves exactly this, and `/pp-change` may not write slices.
  const unplannedCaps = blocking.map((e) => (e.rule === 'T06' ? /capability (CAP-\d+) has no slice/.exec(e.message)?.[1] : undefined));
  if (blocking.length && unplannedCaps.every(Boolean)) {
    const n = unplannedCaps.length;
    return result(`${n} ${n === 1 ? 'capability has' : 'capabilities have'} no slice (${unplannedCaps.join(', ')}); plan ${n === 1 ? 'it' : 'them'} before anything that checks the whole project, such as applying a design change.`, [
      { who: 'agent', what: `Plan the slices of ${unplannedCaps.join(', ')}, and show the person the list before writing it`, command: `/pp-plan ${unplannedCaps.join(',')}` },
    ]);
  }
  if (blocking.length) {
    return result(`The contract has ${blocking.length} error(s); fix them first, because every other step assumes a valid project.`, [
      { who: 'anyone', what: 'See the errors', command: 'ppc validate' },
    ]);
  }

  if (unplanned) {
    const undecided = (model.additions?.data.additions ?? []).filter((a) => a.decision === 'pending');
    if (undecided.length) {
      return result('The design has additions nobody decided; decide them before planning slices, or the plan would be built on things you may cut.', [
        { who: 'human', what: `Decide on ${undecided.length === 1 ? undecided[0].id : undecided.length <= 4 ? undecided.map((a) => a.id).join(', ') : `${undecided.length} additions (${undecided[0].id} to ${undecided.at(-1).id})`}: read them with \`ppc additions\`, then tell your assistant what to cut or keep, or accept the recommended ones`, command: 'ppc decide-addition --accept-recommended [--but-cut <ids>] [--but-keep <ids> --reason <why>]', decision: { type: 'additions' } },
      ]);
    }
    const unapplied = (model.additions?.data.additions ?? []).filter((a) => a.decision === 'cut' && a.applied !== true);
    if (unapplied.length) {
      return result('Additions were decided to be cut but the design still contains them; carry the cuts out before planning slices (rule X04).', [
        { who: 'agent', what: `Remove ${unapplied.map((a) => a.id).join(', ')} from the design and record them as non-goals`, command: '/pp-design cuts' },
      ]);
    }
    if (undecidedStandards.length) return result('Before planning: decide how this project handles security, observability, git, CI, experience and code review, so the slices are planned knowing it.', [decideStandards, ...dueAgain]);
    if (dueAgain.length) return result('A standard that waited has its trigger now; decide it again before planning.', dueAgain);
    if (hasFrontend && !model.ui) return result('The design has a frontend and no interface yet; design it before planning, so every slice on a screen is built to an approved mockup.', [designUi]);
    if (unapprovedScreens.length) return result(`${unapprovedScreens.length} screen mockup${unapprovedScreens.length === 1 ? ' waits' : 's wait'} for the person's approval before slices are planned.`, unapprovedScreens.map(screenDecision));
    return result('The design is ready and no slices are planned yet.', [{ who: 'agent', what: 'Plan the thin vertical slices from the design; the person approves the list before it is written', command: SLICES }]);
  }

  const open = live.find((s) => s.status === 'in_progress');
  if (open) {
    const asked = pending.find((c) => c.raised_by === open.id);
    if (asked) {
      const why = asked.status === 'open' ? 'a person has not decided it yet' : 'it is accepted and waits for the design to be revised';
      return result(`${open.id} "${open.title}" is paused: it raised ${asked.id} ("${asked.title}"), and ${why}.`, [changeAction(asked)], asked);
    }
    const { headline, actions } = inProgressActions(open, subjects, facts, model.blueprint?.data);
    return result(headline, actions);
  }

  // A closed slice whose branch is still checked out: the main branch does not know it is closed until its pull request is merged, and the
  // next slice starts from the main branch.
  const unmerged = byPullRequest(chosen) && live.find((s) => s.status === 'done' && facts.branch === sliceBranch(s.id));
  if (unmerged) {
    return result(`${unmerged.id} "${unmerged.title}" is closed, and its branch is still checked out: the next slice starts from the main branch, once its pull request is merged.`, [
      { who: 'agent', what: 'Go back to its pull request: its checks, conflicts and comments, and put the merge to the person', command: `/pp-pr ${unmerged.id}` },
    ]);
  }

  // The same in the folder of a slice that ppc joins (docs/parallel-plan.md, PAR-11): what comes next is in the main folder.
  if (facts.join) {
    const { slice, main, command, joined } = facts.join;
    if (joined) return result(`${slice} is closed and joined to the main branch. Nothing is left to do in this folder: close this chat, and go on in ${main}.`, []);
    return result(`${slice} is closed and waits to be joined to the main branch.`, [{ who: 'agent', what: 'Join it on this machine, only if all the tests pass with the main branch in it; nothing is pushed', command }]);
  }

  const own = facts.own && live.find((s) => s.id === facts.own);
  if (facts.launched && own?.status === 'done') return result(`${own.id} is closed. Nothing is left to do in this folder: the program that launched this chat joins it. End your turn.`, []);

  // what another worktree of the clone has open or closed is not offered here: `ppc start` would refuse it. The folder that `ppc parallel start`
  // made for a slice offers that one alone
  const free = (s) => !unfinished(s, byId).length && !facts.elsewhere?.has(s.id) && (!own || own.status === 'done' || s.id === own.id);
  const ready = live.find((s) => s.status === 'ready' && free(s));
  if (ready) {
    return result(`${ready.id} "${ready.title}" is approved and ready.`, [{ who: 'anyone', what: `Start it (${['skeleton', 'feature', 'fix'].includes(ready.type) && modeOf(model.blueprint.data, ready) === 'light' ? 'build' : 'red'} phase)`, command: `ppc start ${ready.id}` }]);
  }

  const approvable = live.find((s) => s.status === 'planned' && free(s));
  const redraw = approvable ? redrawFirst(model, approvable) : [];
  if (redraw.length) {
    // the design says in a field what prose used to say: approving this slice would build it to a mockup that does not draw it (SL-040)
    return result(`Nothing is approved to start. ${approvable.id} "${approvable.title}" is next, but the design asks that a mockup be redrawn first.`, [
      { who: 'agent', what: `Redraw ${redraw.map((r) => `${r.id} "${r.name}" (${r.lacks})`).join('; ')} with the person before ${approvable.id} is approved, then the person approves the new mockup`, command: '/pp-design ui' },
    ]);
  }
  if (approvable) {
    return result(`Nothing is approved to start. ${approvable.id} "${approvable.title}" is the next planned slice.`, [
      { who: 'human', what: 'Read the slice (behavior, acceptance, out of scope) and approve it to start', command: `ppc approve ${approvable.id}`, decision: { type: 'slice', id: approvable.id } },
    ]);
  }

  if (live.every((s) => s.status === 'done')) return { ...result('Every slice is done. Plan the next capability, or decide on the debt that is waiting.', []), release: true };
  const taken = live.filter((s) => ['planned', 'ready'].includes(s.status) && !unfinished(s, byId).length).map((s) => s.id);
  if (taken.length) return result(`Nothing can start here: ${taken.join(', ')} ${taken.length === 1 ? 'is' : 'are'} in progress or closed${taken.some((id) => facts.elsewhere?.get(id)?.status === 'prepared') ? ', or waiting to start,' : ''} in another worktree, and everything else waits for unfinished work.`, []);
  return result('Nothing can start: every remaining slice waits for unfinished work.', []);
}

const RELEASE_CHECK = 'ppc release-check';

export function renderNext(next, { suggest = true } = {}) {
  const line = (a) => `  [${a.who}${a.optional ? ', optional' : ''}] ${a.what}\n      ${a.command}`;
  const production = (d) => [`Production: ${d.why}.`, `      ${d.command}`, ''];
  const out = [...(next.deploy?.urgent ? production(next.deploy) : []), next.headline, ''];
  if (next.delegated) out.push(next.delegated.line, ...(next.delegated.left_out ?? []).map((x) => `  You are asked about ${x.id} "${x.title}": ${x.why}`), '');
  if (next.actions.length) out.push('Next:', ...next.actions.map(line), '');
  // not at the session start: there it would be read out every time
  if (suggest && next.release) out.push('To see what holds the project up before production:', `      ${RELEASE_CHECK}`, '');
  if (suggest && next.suggest?.length) out.push('In Claude Code (you type it):', ...next.suggest.map((s) => `  ${s.command}  (${s.why})`), '');
  const waiting = next.waiting.filter((a) => !a.inbox);
  if (waiting.length) out.push('Also waiting for a person:', ...waiting.map(line), '');
  if (next.put_off?.length) out.push('Put off by you, and not asked again until a day has passed:', ...next.put_off.map((x) => `  ${x.id} ${x.title}${x.cost ? ` (waiting costs ${x.cost})` : ''}\n      ppc ask ${x.id}`), '');
  const inbox = inboxOf(next);
  if (inbox.length) out.push(`${inbox.length} ${inbox.length === 1 ? 'thing waits' : 'things wait'} for your look (${inboxSummary(inbox)}); none holds the work up. See them, oldest first:`, '      ppc inbox', '');
  if (suggest && next.deploy && !next.deploy.urgent) out.push(...production(next.deploy));
  if (suggest && next.incidents) out.push(...production(next.incidents));
  if (next.changes.length) out.push('Design changes:', ...next.changes.map((a) => (a.command ? line(a) : `  ${a.what}`)), '');
  if (next.blocked.length) out.push('Blocked:', ...next.blocked.map((b) => `  ${b.slice} waits for ${b.waits_for.join(', ')}`), '');
  if (next.elsewhere?.length) out.push('In another worktree:', ...next.elsewhere.map((e) => `  ${e.slice} is ${stateWords(e.status)} in ${e.folder}`), '');
  if (next.parallel?.run) out.push('The pace is automatic: to launch the chats that can go, and join what is closed:', '      ppc parallel run', '');
  if (next.parallel?.waiting) out.push(`${next.parallel.waiting} ${next.parallel.waiting === 1 ? 'decision waits' : 'decisions wait'} for you in the folders of other slices:`, '      ppc inbox --all', '');
  if (next.parallel?.finish) out.push('Closed in a folder of its own; once its chat is closed, join it and clear up:', ...next.parallel.finish.map((id) => `  ${id}\n      ppc parallel finish ${id}`), '');
  if (next.parallel?.group) out.push('Can go side by side, each in a folder of its own:', `  ${next.parallel.group.join(', ')}`, `      ${next.parallel.command}`, '');
  if (next.answered?.length) {
    const time = (at) => new Date(at * 1000).toTimeString().slice(0, 5);
    out.push('Answered in the panel but not carried out:', ...next.answered.map((a) => `  ${a.decision.id ?? a.decision.type}: "${a.label.split(' — ')[0]}" at ${time(a.at)}, ${a.fresh ? 'still valid: run it now' : 'expired: ask again'}\n      ${a.command}`), '');
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

/** Where the project stands, in one screen. `findings` are the validator's findings. */
export function overview(model, findings = []) {
  const bp = model.blueprint.data;
  const slices = model.slices.map((s) => s.data).sort((a, b) => a.id.localeCompare(b.id));
  const count = (status) => slices.filter((s) => s.status === status).length;
  const out = [`${bp.project.name} (blueprint revision ${bp.revision})`, ''];
  out.push(`${slices.length} slices · planned ${count('planned')} · ready ${count('ready')} · in progress ${count('in_progress')} · done ${count('done')}`);
  const open = slices.find((s) => s.status === 'in_progress');
  out.push(open ? `In progress: ${open.id} "${open.title}", phase ${open.phase}` : 'In progress: nothing');
  out.push('', 'Capabilities:');
  for (const cap of bp.capabilities) {
    const own = slices.filter((s) => s.capability === cap.id && s.status !== 'dropped');
    out.push(`  ${cap.id} ${cap.name} (${cap.priority}): ${own.filter((s) => s.status === 'done').length}/${own.length} done`);
  }
  const closed = slices.filter((s) => s.status === 'done' && ['skeleton', 'feature', 'fix'].includes(s.type) && s.audit);
  const untested = closed.filter((s) => s.audit.test_lines === 0);
  out.push('', `Verification: ${closed.length - untested.length} of ${closed.length} closed work slices changed tests (policy ${bp.test_policy ?? 'optional'})${untested.length ? `; no tests: ${untested.map((s) => s.id).join(', ')}` : ''}`);
  out.push('', 'Technical debt by component:');
  const debt = model.debt.flatMap((d) => d.data.entries);
  for (const component of bp.components.map((c) => c.id)) {
    const entries = debt.filter((e) => e.component === component);
    const n = (status) => entries.filter((e) => e.status === status).length;
    out.push(`  ${component}: proposed ${n('proposed')} · open ${n('open')} · scheduled ${n('scheduled')} · paid ${n('paid')}`);
  }
  const errors = findings.filter((f) => f.severity === 'error').length;
  out.push('', `Contract: ${errors} error(s), ${findings.length - errors} warning(s)`);
  return out.join('\n') + '\n';
}

/**
 * Where a project stands before there is a model to read: 'not-set-up' (pp-suite is not installed), 'no-design' (installed,
 * and `.architect/` is absent or empty) or 'has-design'. A half-written `.architect/` counts as 'has-design': the missing
 * files are then a real fault and `ppc validate` names them.
 */
export function designState(root) {
  if (!existsSync(join(root, INSTALLED))) return 'not-set-up';
  const dir = join(root, '.architect');
  try {
    return readdirSync(dir).length ? 'has-design' : 'no-design';
  } catch {
    return existsSync(dir) ? 'has-design' : 'no-design';
  }
}

/** The next step of a project that is set up but has no design: not a fault, the first step. Same shape as `nextSteps`. */
export function noDesignNext() {
  return {
    headline: 'No design yet. pp-suite is set up; the design comes first.',
    actions: [
      { who: 'human', what: 'Answer The Architect\'s interview; it writes a blueprint file', command: '/architect' },
      { who: 'agent', what: 'Convert the blueprint into the design files (.architect/), then check them with `ppc validate --design`', command: `${HANDOFF} <blueprint file>` },
    ],
    waiting: [],
    blocked: [],
    changes: [],
  };
}

/**
 * The same next step as data, for a skill to read. `kind` is what the reader does with it: `decision` (a person decides, the
 * assistant carries it out), `human-step` (a person does something that is not an approval), `agent-step` (run the skill in
 * `skill`), `run` (a plain `ppc` command) or `none`.
 */
export function nextJson(next) {
  const first = next.actions[0];
  const kind = !first ? 'none' : first.decision ? 'decision' : first.who === 'human' ? 'human-step' : first.command.startsWith('/') ? 'agent-step' : 'run';
  const slim = (a) => ({ who: a.who, what: a.what, command: a.command, decision: a.decision ?? null });
  return {
    headline: next.headline,
    kind,
    who: first?.who ?? null,
    what: first?.what ?? null,
    command: first?.command ?? null,
    // the Skill tool takes the name without the slash, and the words after it as arguments
    skill: kind === 'agent-step' ? first.command.split(' ')[0].replace(/^\//, '') : null,
    args: kind === 'agent-step' ? first.command.split(' ').slice(1).join(' ') || null : null,
    decision: first?.decision ?? null,
    optional: next.actions.slice(1).map(slim),
    waiting: next.waiting.filter((a) => !a.inbox).map(slim),
    inbox: (() => {
      const items = inboxOf(next);
      return { count: items.length, summary: inboxSummary(items), items: items.map((a) => ({ ...slim(a), since: a.since ?? null })) };
    })(),
    // proposed debt the person answered "not yet" to in the last day: said, not asked
    put_off: next.put_off ?? [],
    changes: next.changes.map(slim),
    blocked: next.blocked,
    // the slices another worktree of this clone has: only there when there are some
    ...(next.elsewhere ? { elsewhere: next.elsewhere } : {}),
    // only with a list of slices handed over: where it stands
    ...(next.delegated ? { delegated: next.delegated } : {}),
    // only in the assisted and automatic paces, and in the main folder (docs/parallel-plan.md, PAR-10)
    ...(next.parallel ? { parallel: next.parallel } : {}),
    // the production standard has a command that deploys: what waits, or that what is in service is not certain (`urgent`)
    deploy: next.deploy ?? null,
    // the production standard has a command that lists the errors in service, and it is time to look
    incidents: next.incidents ?? null,
    // every slice is done: /pp runs it and tells the person what is missing for production
    release_check: next.release ? RELEASE_CHECK : null,
    answered: (next.answered ?? []).map((a) => ({ decision: a.decision, command: a.command, label: a.label, at: a.at, fresh: a.fresh })),
    // commands the person types in Claude Code; never run by the agent
    suggest: (next.suggest ?? []).map((s) => ({ command: s.command, why: s.why })),
    // Claude Code commands the slice in progress runs, in their phase (docs/how-it-works.md#steps): read by /pp-build and /pp-audit
    steps: (next.steps ?? []).map((s) => ({ id: s.id, phase: s.phase, command: s.command, why: s.why })),
  };
}
