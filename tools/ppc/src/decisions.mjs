import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CYCLE_TYPES, modeOf, payProblem, paysWith, riskOf, screenApproved, redrawFirst } from './policy.mjs';
import { howLong, lastRun, sliceProductionFiles } from './mutation.mjs';
import { askMutationCommand, askMutationStandard, globsOf, mutationCommand, mutationStandard } from './mutationchoice.mjs';
import { MUTATORS, groupFiles } from './mutators/index.mjs';
import { deployQuestion, rollbackQuestion, short } from './deploy.mjs';
import { allPaths, sliceCommits } from './gitmeasure.mjs';
import { glanceStandard, lookAt } from './glance.mjs';
import { openReviews, modesFor, pendingReviews } from './review.mjs';
import { pendingOutside, renderGuide } from './guide.mjs';
import { generatedGlobs, testGlobs, isTestPath } from './testpaths.mjs';
import { SURFACES, surfacesFor } from './rubric.mjs';
import { stepsFor } from './steps.mjs';
import { maturityReport } from './maturity.mjs';
import { LEVELS } from './maturity-rubric.mjs';
import { MEASURED } from './maturity-detect.mjs';
import { decisionWords, parseUse, ROLES, sameTool, toolFromFlags, toolsFor, toolsIn, undecidedRoles } from './tools.mjs';
import { hasTool } from './inventory.mjs';
import { cardFiles, filesOf } from './fileindex.mjs';
import { behindDesign, whereabouts } from './worktrees.mjs';
import { askSmallDebt, askStop, leftOutWords, offerFor } from './autonomy.mjs';
import { ownPractices } from './practices.mjs';
import { ASKED, PRODUCTION_COMMANDS, productionProblem, splitCommands, mayBeNotNeeded, BY_ID, CUSTOM, TRIGGERS, recommend, renderStandards, describeAnswer, projectFacts, standardsFor, triggerFired } from './standards.mjs';
import { secretProblem } from './scan.mjs';

// The card of one thing a person decides, in plain words: what it is and what approving it means. `ppc show <id>` prints it and
// the `/pp` skill shows it in the chat before asking. Pure over the loaded model, except the red tests, whose files come from
// git and are handed in.

const row = (label, text) => `  ${`${label}:`.padEnd(17)}${text}`;

/** The text under `## <name>` in a markdown body, trimmed; undefined when there is no such section. */
function section(body, name) {
  const match = new RegExp(`^## ${name}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(body ?? '');
  return match?.[1].trim() || undefined;
}
const oneLine = (text) => text.replace(/\s*\n\s*/g, ' ');
// What to read before deciding, as links the chat (and VS Code) can open: the person gets the file at once, not a path to look for.
const readList = (paths) => {
  const unique = [...new Set(paths.filter(Boolean))];
  return unique.length ? ['', 'Read:', ...unique.map((p) => `  [${p}](${p})`)] : [];
};
/** The links of a card, from the folder where it is asked for: those of a card about another folder start with the way to it. */
export const linksFrom = (card, way) => (way ? card.replace(/\[([^\]:]+)\]\(\1\)/g, (_, path) => `[${way}/${path}](${way}/${path})`) : card);
const bullets = (text) => text.split('\n').map((l) => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);

// The debt a slice pays, and the open debt in its components that no slice pays yet: shown when it is approved, so debt meant for
// it is not forgotten (the first real project approved SL-010 17 minutes after debt meant for it, and nothing said so).
const debtEntries = (model) => model.debt.flatMap((d) => d.data.entries);
const paidBy = (model, s) => debtEntries(model).filter((e) => e.paid_by === s.id && e.status === 'scheduled');
const COST = { high: 0, medium: 1, low: 2 };
const costOf = (e) => COST[e.cost_of_delay?.level] ?? 3;
const openHere = (model, s) => (['planned', 'ready'].includes(s.status) ? debtEntries(model).filter((e) => e.status === 'open' && !payProblem(s, e)).sort((a, b) => costOf(a) - costOf(b)) : []);

// The size a slice was estimated at, against the budget before it is built and against what was measured after (B02).
const budgetOf = (model) => model.blueprint?.data.budgets?.max_slice_production_lines;
const overBudget = (model, s) => s.estimate && budgetOf(model) !== undefined && s.estimate.production_lines > budgetOf(model);
function sizeLine(model, s) {
  if (!s.estimate) return null;
  const { production_lines: n, basis } = s.estimate;
  if (s.audit) return `estimated ${n}, measured ${s.audit.production_lines} production lines`;
  const budget = budgetOf(model);
  const over = overBudget(model, s) ? '. Over the budget: split it before approving it, or its close will need an exception' : '';
  return `estimated ${n} of ${budget} production lines (${basis})${over}`;
}

/**
 * While a slice is built, the files that already exist in its components, so the agent sees what is there before writing a helper
 * that exists (docs/how-it-works.md). Not before: the approval is the person's, and a list of files does not help it.
 */
function existingFiles(model, s) {
  if (s.status !== 'in_progress' || !model.root || !s.components?.length) return [];
  const files = filesOf(model.root, model, s.components);
  if (!files?.length) return [];
  return [row('Existing files', `${files.length} in ${s.components.join(', ')}. Reuse what does the job before writing new code`), ...cardFiles(files, s.id)];
}

/**
 * Each component of the slice: the level its design needs and how far its files are (docs/maturity.md). Only once the project grades
 * any component, so a project that does not use it hears nothing; and nothing when the files cannot be read from git.
 */
function maturityRows(model, s) {
  if (!model.maturity?.length || !model.root) return [];
  const lines = [];
  let needed = null;
  for (const id of s.components ?? []) {
    let r;
    try {
      r = maturityReport(model.root, id, { model });
    } catch {
      return [];
    }
    if (!needed || LEVELS.indexOf(r.needed.level) > LEVELS.indexOf(needed)) needed = r.needed.level; // the highest of the slice's components
    const roll = r.rollup;
    let state;
    if (!roll.files) state = 'no files yet';
    else if (!r.reviewed || roll.classified < roll.candidates || roll.graded < roll.files) state = `not graded${roll.candidates > roll.classified ? ` (${roll.candidates - roll.classified} candidates to classify)` : ''}`;
    else state = `${roll.at_needed} of ${roll.graded} files there${roll.weakest[0] ? ` · weakest ${roll.weakest[0].file} (${roll.weakest[0].level})` : ''}`;
    const notMeasured = Object.entries(roll.profiles ?? {}).filter(([p]) => !MEASURED.includes(p));
    const count = notMeasured.reduce((n, [, k]) => n + k, 0);
    if (count) state += ` · ${count} of ${roll.files} files read by detectors not measured (${notMeasured.map(([p]) => p).join(', ')})`;
    lines.push(`      - ${id}: needed ${r.needed.level} · ${state}`);
  }
  if (!lines.length) return [];
  return [row('Maturity', ''), ...lines, `      Code this slice adds must pass the ${needed} checklist (ppc maturity --component <id> --file <path>); existing fails are not this slice's work unless it pays their debt.`];
}
function sliceCard(model, entry, { redFiles, auditInput, changes } = {}) {
  const s = entry.data;
  const red = s.status === 'in_progress' && s.phase === 'red';
  const out = [`${s.id}  ${s.title}`, row('Kind', `${s.type}${s.mode ? `, ${s.mode} cycle` : ''}`)];
  if (s.risk) out.push(row('High risk', riskOf(s)));
  const does = section(entry.body, 'Behavior');
  if (does) out.push(row('Does', oneLine(does)));
  const not = section(entry.body, 'Out of scope');
  if (not) out.push(row('Does not', ''), ...bullets(not).map((b) => `      - ${b}`));
  if (s.acceptance?.length) out.push(row('Checked by', ''), ...s.acceptance.map((a) => `      - ${a.id}: ${a.scenario}`));
  const size = sizeLine(model, s);
  if (size) out.push(row('Size', size));
  if (s.depends_on?.length) out.push(row('Waits for', s.depends_on.join(', ')));
  const redraw = redrawFirst(model, s);
  if (redraw.length) out.push(row('Redraw first', redraw.map((r) => `${r.id} "${r.name}": ${r.lacks}`).join('; ')), '      Do not approve it yet: /pp-design ui redraws the mockup, and the new one is asked for again.');
  // the standards the person adopted that apply to what this slice touches (docs/standards.md)
  const kindOf = new Map((model.blueprint?.data.components ?? []).map((c) => [c.id, c.kind]));
  const applying = standardsFor(model.standards?.data?.standards ?? [], new Set((s.components ?? []).map((c) => kindOf.get(c))));
  if (applying.length) out.push(row('Standards', ''), ...applying.map((a) => `      - ${a.id} ${a.text}`));
  // the tools the person chose for the roles this slice calls for (docs/tools.md): where the work happens, so nobody has to remember
  const tooling = toolsFor(model, s);
  if (tooling.length) out.push(row('Tools', ''), ...tooling.map((a) => `      - ${a.id} ${a.text}`));
  // how someone wants this work done, instead of pp-suite's default (docs/practices.md); the place only, since a card can be pasted anywhere
  const practices = model.root ? ownPractices(model, s) : [];
  if (practices.length) out.push(row('Practices', ''), ...practices.map((p) => `      - ${p.area} ${p.from === 'project' ? `(project): ${p.file}` : '(yours, on this machine)'}`));
  // Claude Code's own commands this slice runs, from the steps table (docs/how-it-works.md#steps)
  const steps = stepsFor(model, s);
  if (steps.length) out.push(row('Steps', ''), ...steps.map((x) => `      - ${x.command} (${x.phase}): ${x.why}`));
  out.push(...existingFiles(model, s));
  out.push(...maturityRows(model, s));
  const pays = paidBy(model, s);
  if (pays.length) out.push(row('Pays', ''), ...pays.map((e) => `      - ${e.id} ${e.title}`));
  const open = openHere(model, s);
  if (open.length) {
    out.push(row('Open debt here', ''), ...open.map((e) => `      - ${e.id} ${e.title} (cost of waiting ${e.cost_of_delay?.level ?? 'unknown'})`));
    // Only a medium or high cost of waiting is put to the person before every approval; asking about all of it each time would
    // teach them to answer "not yet" without reading.
    const urgent = open.filter((e) => costOf(e) <= COST.medium);
    if (urgent.length) out.push(`      Ask before approving it:  ${urgent.map((e) => `ppc ask ${e.id} --pay-in ${s.id}`).join('  ·  ')}`);
  }
  if (red) {
    out.push('', `The red tests are the specification of this slice: approve them only if they say what you want.`, row('Red tests', (redFiles?.length ? redFiles : ['(none found in the red commit)']).join(', ')));
    const changed = changedSince(model, s);
    if (changed) out.push(row('You asked', changed.reason), row('Changed since', changed.files));
    out.push(...readList([...(redFiles ?? []), entry.file]));
    out.push('', 'To approve them:  ppc approve');
  } else {
    out.push(...readList([entry.file, s.status === 'in_progress' && auditInput ? AUDIT_INPUT : null]));
    if (s.status === 'planned') out.push('', `To approve it to start:  ppc approve ${s.id}`);
    if (changes) out.push('', changes);
    // the glance (docs/standards.md, "Experience"): what a person looks at in a closed slice, and how to say they did
    if (s.status === 'done' && !s.glanced_by && glanceStandard(model)) {
      out.push('', 'Look at:', ...lookAt(model, s).map((l) => `  - ${l}`), '', `To say you looked:  ppc glance ${s.id}   (or --skip, if you will not)`);
    }
  }
  return out.join('\n');
}

function debtCard(register, entry) {
  const out = [`${entry.id}  ${entry.title}`, row('Component', entry.component), row('What', oneLine(entry.description ?? ''))];
  if (entry.cost_of_delay) out.push(row('Cost of waiting', `${entry.cost_of_delay.level} — ${entry.cost_of_delay.rationale}`));
  if (entry.trigger) out.push(row('Look again', entry.trigger));
  out.push(...readList([register.file]));
  out.push('', `To keep it as debt to pay:  ppc approve ${entry.id}`, `To live with it, with a reason:  ppc approve ${entry.id} --accept "<why>"`, `To drop it:  ppc approve ${entry.id} --drop --reason "<why>"`);
  return out.join('\n');
}

function screenCard(model, s) {
  const out = [`${s.id}  ${s.name}`, row('Shows', s.capabilities.join(', ')), row('States', s.states.join(', '))];
  const approved = screenApproved(model, s);
  out.push(row('Approved', approved ? `by ${s.approved_by}` : s.approved_by ? `by ${s.approved_by}, but it changed since` : 'not yet'));
  out.push('', 'Open the mockup in a browser and look at every state before deciding.');
  out.push(...readList([s.mockup, s.image, model.ui.file]));
  if (!approved) out.push('', `To approve it as the reference the slices build to:  ppc approve ${s.id}`);
  return out.join('\n');
}
const screenOf = (model, id) => model.ui?.data?.screens?.find?.((s) => s.id === id);

function changeCard(model, entry) {
  const out = [`${entry.data.id}  ${entry.data.title}`, row('Raised by', entry.data.raised_by), row('Status', entry.data.status)];
  const problem = section(entry.body, 'Problem');
  if (problem) out.push(row('Problem', oneLine(problem)));
  const proposal = section(entry.body, 'Proposal');
  if (proposal) out.push(row('Proposal', oneLine(proposal)));
  // the request, then the parts of the design it would change: the blueprint holds the quality attributes, budgets and
  // components; architecture.md describes the components; each decision has its own file
  const affects = entry.data.affects ?? {};
  const adrs = (affects.adrs ?? []).map((id) => model.adrs.find((a) => a.data.id === id)?.file);
  out.push(...readList([entry.file, model.blueprint?.file, affects.components?.length ? '.architect/architecture.md' : null, ...adrs]));
  out.push('', `To accept it:  ppc decide-change ${entry.data.id} --accept`, `To reject it:  ppc decide-change ${entry.data.id} --reject --reason "<why>"`);
  return out.join('\n');
}

function rereadCard(model) {
  const revision = model.blueprint.data.revision;
  const { here, elsewhere } = behindDesign(model);
  const behind = here.map((s) => s.data);
  if (!behind.length) return null;
  const oldest = Math.min(...behind.map((s) => s.blueprint_revision));
  const changes = model.changeRequests.map((c) => c.data).filter((c) => c.status === 'applied' && (c.blueprint_revision ?? 0) >= oldest);
  const out = [`The design is at revision ${revision}; ${behind.length} slice${behind.length === 1 ? '' : 's'} were planned against an older one`];
  out.push(row('Changed since', changes.length ? '' : 'a revision without an applied change request (see the design)'), ...changes.map((c) => `      - ${c.id}: ${c.title}`));
  out.push(row('Slices behind', behind.map((s) => `${s.id} (revision ${s.blueprint_revision})`).join(', ')));
  if (elsewhere.length) out.push(row('Not here', `${whereabouts(elsewhere)}; reread there`));
  out.push(...readList([...model.changeRequests.filter((c) => changes.includes(c.data)).map((c) => c.file), model.blueprint.file]));
  out.push('', 'Reading them means you looked at what changed and the slices still fit.', '', 'To say so for all of them:  ppc reread --all', 'For some:  ppc reread SL-003 SL-004');
  return out.join('\n');
}

/** The card for a slice, debt entry or change request id, or null when there is none. The word `reread` is the slices behind the design. */
const standardsOf = (model) => model.standards?.data?.standards ?? [];
const factsOf = (model) => model.facts ?? (model.root ? projectFacts(model.root) : {});
const recommendedOf = (model) => recommend(model.blueprint.data, factsOf(model));
const undecidedStandards = (model) => ASKED.filter((s) => !standardsOf(model).some((x) => x.id === s.id && x.decision !== 'pending'));

// How a review is done: the person's choice, asked each time (docs/standards.md, "Experience")
const MODE_WORDS = {
  explain: ['Explain first, then do it', 'The agent tells you what it will check and how, and then checks it'],
  guide: ['Guide me, I will try it', 'You are told what to try and with which tools, and you try it; nothing is run for you'],
  delegate: ['Do it for me', 'The agent inspects it by itself and reports; anything it would install is asked about first (the list of tools you allow is planned, not built)'],
};

/** What a review of a capability (or of the project, with `project`) covers: its closed slices and the surfaces a person meets in them. */
function reviewScope(model, scope) {
  const built = model.slices.map((s) => s.data).filter((s) => s.status === 'done' && (scope === 'project' || s.capability === scope));
  const kindOf = new Map((model.blueprint?.data.components ?? []).map((c) => [c.id, c.kind]));
  return { built, surfaces: surfacesFor(built.flatMap((s) => (s.components ?? []).map((c) => kindOf.get(c)))) };
}

function reviewCard(model, scope) {
  const { built, surfaces } = reviewScope(model, scope);
  if (!built.length) return null;
  const cap = model.blueprint.data.capabilities.find((c) => c.id === scope);
  const start = scope === 'project' ? 'ppc review --project' : `ppc review ${scope}`;
  return [
    scope === 'project' ? 'Review of the whole project' : `${scope}  ${cap?.name ?? ''}`.trimEnd(),
    row('Closed slices', built.map((s) => `${s.id} "${s.title}"`).join(', ')),
    row('The review covers', surfaces.length ? surfaces.map((s) => SURFACES[s].title).join(', ') : 'nothing a person meets here yet: add a surface with --surface cli or --surface docs'),
    row('What it is', 'The whole, judged against a short rubric (ppc rubric), where each criterion says its source. A fresh agent session answers it and proposes each finding as technical debt; you decide on that debt as on any other. It holds nothing up.'),
    row('Ways to do it', ''),
    ...modesFor(model).map((m) => `      - ${m}: ${MODE_WORDS[m][1]}`),
    '', `To start it:  ${start} --mode <${modesFor(model).join('|')}>   (ppc ask ${scope === 'project' ? 'review' : scope} puts the choice to you)`,
  ].join('\n');
}

function askReview(model, id) {
  const scope = id === 'review' ? 'project' : id;
  if (scope === 'project' ? !reviewScope(model, scope).built.length || openReviews(model).some((r) => r.scope.type === 'project') : !pendingReviews(model).some((c) => c.id === scope)) return null;
  const base = scope === 'project' ? 'ppc review --project' : `ppc review ${scope}`;
  const what = scope === 'project' ? 'the whole project' : `${scope} "${model.blueprint.data.capabilities.find((c) => c.id === scope)?.name}", now complete,`;
  return { questions: [{ question: `Review ${what} as a person would meet it? Choose how it is done.`, header: 'Review', multiSelect: false, options: [
    ...modesFor(model).map((m) => choose(MODE_WORDS[m][0], `${base} --mode ${m}`, MODE_WORDS[m][1])),
    { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
  ] }] };
}

/** A review in plain words; when it waits for an outside test, with the guide. */
function reviewStatusCard(model, r) {
  const out = [
    `${r.id}  Review of ${r.scope.type === 'project' ? 'the whole project' : r.scope.ref}`,
    row('Mode', `${r.mode}, chosen by ${r.mode_chosen_by}`),
    row('Surfaces', r.surfaces.map((s) => SURFACES[s].title).join(', ')),
    row('State', r.status === 'closed' ? `closed ${r.closed_on}` : 'open: /pp-experience carries it out'),
    ...(r.findings?.length ? [row('Findings', r.findings.join(', '))] : []),
    ...(r.outside_by ? [row('Outside test', `${r.outside_skipped ? 'skipped' : 'done'} (${r.outside_by}, ${r.outside_on})`)] : []),
  ];
  if (pendingOutside(model).some((x) => x.id === r.id)) out.push('', renderGuide(model, r).trimEnd());
  return out.join('\n');
}

export function renderDecision(model, id, extra = {}) {
  if (id === 'standards' || BY_ID.has(id)) {
    if (!model.blueprint) return null;
    return renderStandards(standardsOf(model), recommendedOf(model), { bp: model.blueprint.data, facts: factsOf(model), only: id === 'standards' ? undefined : id });
  }
  if (id === 'reread') {
    const card = rereadCard(model);
    return card ? `${card}\n` : null;
  }
  if (id === 'review' || (/^CAP-\d{3}$/.test(id) && pendingReviews(model).some((c) => c.id === id))) {
    const card = reviewCard(model, id === 'review' ? 'project' : id);
    return card ? `${card}\n` : null;
  }
  const review = (model.reviews ?? []).find((r) => r.data.id === id);
  if (review) return `${reviewStatusCard(model, review.data)}\n`;
  const slice = model.slices.find((s) => s.data.id === id);
  if (slice) return `${sliceCard(model, slice, extra)}\n`;
  for (const register of model.debt) {
    const entry = register.data.entries.find((e) => e.id === id);
    if (entry) return `${debtCard(register, entry)}\n`;
  }
  const shown = screenOf(model, id);
  if (shown) return `${screenCard(model, shown)}\n`;
  const change = model.changeRequests.find((c) => c.data.id === id);
  return change ? `${changeCard(model, change)}\n` : null;
}

/** The files the red commits of a slice changed: those of the newest, and those of the others that are still there. [] outside git, or with none. */
export function redCommitFiles(root, id) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const [last, ...before] = git('log', '--format=%H %s').split('\n').filter((l) => l.slice(41).startsWith(`red(${id})`)).map((l) => allPaths(root, l.slice(0, 40)));
    return [...new Set([...(last ?? []), ...before.flat().filter((path) => existsSync(join(root, path)))])];
  } catch {
    return [];
  }
}

/** For red tests a person sent back or reopened: what they asked, and the test files that changed since the tests they saw. Null for any other. */
function changedSince(model, s) {
  const last = s.tests_changes?.at(-1);
  if (!last) return null;
  let files = [];
  try {
    const raw = execFileSync('git', ['diff', '--relative', '--name-status', '--no-renames', '-z', last.approved_at ?? last.at, 'HEAD'], { cwd: model.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\0');
    for (let i = 0; i + 1 < raw.length; i += 2) if (isTestPath(raw[i + 1], testGlobs(model.blueprint?.data))) files.push(`${raw[i + 1]}${raw[i] === 'D' ? ' (deleted)' : ''}`);
  } catch {
    files = null; // that commit is not in this clone
  }
  return { reason: last.reason, files: !files ? 'not known: the commit they were at is not here' : files.join(', ') || 'no test file' };
}

// ── the question for the panel ───────────────────────────────────
// The option that carries out a decision ends with ` — <the exact command>`. A person who picks it is choosing that command, and
// the guard (sddpp-guard) lets exactly that command through once. Words before the dash may be put in the person's language;
// the command may not change. The reasons recorded by the debt and change options are fixed text: the panel cannot carry free text.
export const ACCEPT_REASON = 'accepted in the panel';
export const REJECT_REASON = 'rejected in the panel';
export const DROP_REASON = 'dropped in the panel';
export const NOT_NEEDED_REASON = 'not needed, decided in the panel';
export const NOT_MEASURED_REASON = 'no command measures the quality targets, decided in the panel';

// Where a deferred standard can wait for next once its trigger has happened (S02 asks again on every run until it is decided again).
const POSTPONE = { ci: ['ci_config'], observability: ['backend_component', 'infra_component'], security: ['backend_component', 'database_component'] };
const SAY_NO = [
  { label: 'I want to change something', description: 'Nothing is decided yet; say what to change and it is redone' },
  { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
];
const choose = (words, command, description) => ({ label: `${words} — ${command}`, description });
export class DecisionError extends Error {}
// The audit input the audit skill writes; `ppc finish` reads it.
export const AUDIT_INPUT = '.sddpp/audit-input.json';

/** A reason that a label can carry as one quoted argument, or an error that says why not. */
function carried(flag, reason) {
  if (reason === undefined) return '';
  if (reason.includes('"')) throw new DecisionError(`${flag}: the reason cannot contain a double quote; reword it`);
  if (reason.trim().length < 10) throw new DecisionError(`${flag}: the reason needs at least 10 characters`);
  return ` ${flag} "${reason.trim()}"`;
}

/** The panel question (the input of the AskUserQuestion tool) for a decision, or null when there is nothing to decide on that id. */
/** The command that records one answer for a standard. */
function standardCommand(id, answer) {
  if (answer.decision === 'adopt') return `ppc decide-standard ${id} --adopt ${answer.choice}`;
  if (answer.decision === 'later') return `ppc decide-standard ${id} --later --trigger ${answer.trigger}`;
  return `ppc decide-standard ${id} --not-needed --reason "${answer.reason}"`;
}

/** A one-line value that can ride in a quoted argument of the command, or an error that says why not. */
function carriedValue(flag, value, { min, max }) {
  const text = String(value).trim();
  if (text.includes('"') || /[\r\n]/.test(text)) throw new DecisionError(`${flag}: it cannot contain a double quote or a line break`);
  if (text.length < min || text.length > max) throw new DecisionError(`${flag}: it needs ${min} to ${max} characters`);
  return text;
}

/** The panel questions about what the experience standard carries: the command that measures, the tools the agent may use. */
function askExperienceExtras(model, { measure, tools, addTool, noMeasure }) {
  const own = standardsOf(model).find((x) => x.id === 'experience' && x.decision === 'adopt');
  if (!own) return null;
  const No = { label: 'No', description: 'Nothing is decided; it waits for you' };
  if (noMeasure) {
    if (own.measure_declined) return null;
    return { questions: [{ question: 'No command measures the quality targets of this project, and S04 keeps saying so. Decide that none does, so it stops?', header: 'Experience', multiSelect: false, options: [
      choose('Yes, none measures them', `ppc decide-standard experience --measure-none --reason "${NOT_MEASURED_REASON}"`, 'S04 stops warning; the targets stay declared and are looked at by a person. A command decided later replaces this'), No] }] };
  }
  if (measure !== undefined) {
    const command = carriedValue('--measure', measure, { min: 3, max: 300 });
    return { questions: [{ question: `Record \`${command}\` as how this project measures its quality targets? The audit of a slice will run it, so read it first.`, header: 'Experience', multiSelect: false, options: [
      choose('Yes, record it', `ppc decide-standard experience --measure "${command}"`, 'The audit of each slice runs it and records the numbers against the quality targets; you can change it later'), No] }] };
  }
  if (tools !== undefined) {
    const names = String(tools).split(',').map((t) => carriedValue('--tools', t, { min: 2, max: 80 }));
    return { questions: [{ question: `Allow the agent to use ${names.join(', ')}? pp-suite did not verify them: the agent names them from its own knowledge. Each is run temporarily, outside the repository, and is never added to its dependencies.`, header: 'Experience', multiSelect: false, options: [
      choose('Yes, allow them', `ppc decide-standard experience --tools "${names.join(',')}"`, 'This becomes the list; a tool outside it is asked about each time'), No] }] };
  }
  const name = carriedValue('--add-tool', addTool, { min: 2, max: 80 });
  if (own.allowed_tools?.includes(name)) return null;
  return { questions: [{ question: `The agent wants to use ${name}, which is not on your list. pp-suite did not verify it. Use it once, add it to the list, or not at all?`, header: 'Experience', multiSelect: false, options: [
    { label: 'Use it once, do not add it', description: 'The agent runs it temporarily, outside the repository, and nothing is recorded' },
    choose('Add it to the list', `ppc decide-standard experience --add-tool "${name}"`, 'It may be used from now on, still only temporarily and outside the repository'),
    { label: 'No, do not use it', description: 'The agent goes on without it, or says what it could not check' }] }] };
}

/**
 * The panel question about production. With no command, how versions reach people; deploying on approval is not offered there as a
 * command, because it needs the one that deploys. With commands, a confirmation that shows each of them as it will run.
 */
function askProduction(model, commands) {
  const own = standardsOf(model).find((x) => x.id === 'production' && x.decision === 'adopt');
  const given = PRODUCTION_COMMANDS.filter((c) => commands[c.flag] !== undefined).map((c) => {
    const problem = productionProblem(commands[c.flag], c.flag);
    if (problem) throw new DecisionError(`--${c.flag}: ${problem}`);
    return { ...c, command: splitCommands(commands[c.flag]).join(' ;; ') };
  });
  const NotYet = { label: 'Not yet', description: 'Nothing is decided; it waits for you' };
  if (given.length) {
    const flags = given.map((c) => ` --${c.flag} "${c.command}"`).join('');
    const has = (field) => own?.[field] ?? given.find((c) => c.field === field)?.command;
    const choice = own?.choice ?? (has('deploy_command') ? 'on-approval' : 'platform');
    const missing = [!has('rollback_command') && 'There is no command to go back to the previous version.', !has('verify_command') && 'No command checks that a version answers.'].filter(Boolean);
    const shown = given.map((c) => { const all = splitCommands(c.command); return `${all.map((x) => `\`${x}\``).join(' and ')} ${all.length > 1 ? c.words.replace(/^lists/, 'list') : c.words}`; }).join('; ');
    const how = choice === 'platform' ? 'The platform deploys when the main branch changes.' : choice === 'on-approval' ? 'You pick each deploy in the panel before it runs.' : '';
    return { questions: [{ question: [`Record this for production? ${shown}.`, how, ...missing, 'Read each command first: it is what will run.'].filter(Boolean).join(' '), header: 'Production', multiSelect: false, options: [
      choose('Yes, record it', `ppc decide-standard production${own ? '' : ` --adopt ${choice}`}${flags}`, own ? 'The other commands stay as they are, and the earlier answer goes to the history' : 'Nothing is deployed now; you can change it later'),
      NotYet] }] };
  }
  const { choices } = BY_ID.get('production');
  const rec = recommendedOf(model).production;
  const now = standardsOf(model).find((x) => x.id === 'production' && x.decision !== 'pending');
  const mark = (choice) => (rec.choice === choice ? ' (recommended)' : '');
  const why = (choice) => (rec.choice === choice ? ` ${rec.why}.` : '');
  const ways = [
    choose(`The platform deploys${mark('platform')}`, 'ppc decide-standard production --adopt platform', `${choices.platform}.${why('platform')}`),
    { label: `I approve each deploy${mark('on-approval')}`, description: `${choices['on-approval']}.${why('on-approval')} Nothing is recorded yet: the agent proposes the commands from your project and puts them to you (ppc ask production --deploy "<command>")` },
  ];
  return { questions: [{ question: `Production: how does a version reach the people who use it?${now ? ` Now: ${describeAnswer(now)} (changing it keeps this in its history).` : ''} Choose Other to describe your own way.`, header: 'Production', multiSelect: false, options: [
    ...(rec.choice === 'platform' ? ways : ways.reverse()),
    choose('It is not deployed', `ppc decide-standard production --not-needed --reason "${NOT_NEEDED_REASON}"`, 'Recorded as not needed, and nothing about production is mentioned again'),
    NotYet] }] };
}

/** The panel question for every undecided standard at once, or for one; the recommendation always first. */
function askStandards(model, id, details, extras = {}, commands = {}, command) {
  if (id === 'experience' && Object.values(extras).some((x) => x !== undefined)) return askExperienceExtras(model, extras);
  if (extras.noMeasure) return null;
  if (!model.blueprint) return null;
  if (id === 'production' && details === undefined) return askProduction(model, commands);
  if (id === 'mutation') {
    if (details !== undefined) throw new DecisionError('mutation takes no rule of your own: ppc ask mutation, or ppc ask mutation --command "<command>"');
    if (command === undefined) return askMutationStandard(model, choose);
    const problem = productionProblem(command);
    if (problem) throw new DecisionError(`--command: ${problem}`);
    if (mutationStandard(model)?.decision !== 'adopt') throw new DecisionError('nobody said yes to mutation testing yet: ppc ask mutation');
    return askMutationCommand(command.trim(), choose);
  }
  const recommended = recommendedOf(model);
  if (id === 'standards') {
    const left = undecidedStandards(model);
    if (!left.length) return null;
    const list = left.map((s) => `${s.id} ${describeAnswer(recommended[s.id])}`).join('; ');
    return { questions: [{ question: `How should this project handle ${left.map((s) => s.id).join(', ')}? Recommended from the design and the repository: ${list}.`, header: 'Standards', multiSelect: false, options: [
      choose('Take the recommendations', 'ppc decide-standard --accept-recommended', 'Each undecided standard is recorded as recommended; any of them can be changed later'),
      { label: 'One by one', description: 'Nothing is decided yet; each standard is asked on its own, with its choices' },
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  const spec = BY_ID.get(id);
  if (details !== undefined) {
    const carriedDetails = carried('--details', details).replace(/^ --details /, '');
    return { questions: [{ question: `Record ${id} as your own rule: ${details.trim()}?`, header: spec.title.slice(0, 12), multiSelect: false, options: [
      choose('Yes, record it', `ppc decide-standard ${id} --adopt ${CUSTOM} --details ${carriedDetails}`, 'It becomes the project\'s standard for this, in your words'),
      { label: 'No', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  const rec = recommended[id];
  const answers = [
    ...Object.keys(spec.choices).map((choice) => ({ decision: 'adopt', choice })),
    ...(mayBeNotNeeded(id) ? [{ decision: 'not_needed', reason: rec.decision === 'not_needed' ? rec.reason : NOT_NEEDED_REASON }] : []),
    ...(rec.decision === 'later' ? [rec] : []),
  ];
  // a standard that waited for something that has happened can wait for the next thing, instead of being asked again at every run
  const waiting = standardsOf(model).find((x) => x.id === id && x.decision === 'later');
  const facts = factsOf(model);
  if (waiting && triggerFired(waiting.trigger, model.blueprint.data, facts)) {
    const next = (POSTPONE[id] ?? []).find((t) => t !== waiting.trigger && !triggerFired(t, model.blueprint.data, facts));
    if (next) answers.push({ decision: 'later', trigger: next });
  }
  const same = (a) => a.decision === rec.decision && a.choice === rec.choice && a.trigger === rec.trigger;
  const ordered = [...answers.filter(same), ...answers.filter((a) => !same(a))];
  const words = (a) => (a.decision === 'adopt' ? a.choice : a.decision === 'later' ? `Later, when ${TRIGGERS[a.trigger]}` : 'Not needed');
  const meaning = (a) => (a.decision === 'adopt' ? spec.choices[a.choice] : a.decision === 'later' ? 'Nothing is adopted now; ppc next asks again when that happens' : `Recorded with the reason "${a.reason}"`);
  const options = ordered.map((a, i) => choose(`${words(a)}${i === 0 ? ' (recommended)' : ''}`, standardCommand(id, a), i === 0 ? `${meaning(a)}. ${rec.why}` : meaning(a)));
  const kept = options.slice(0, 3);
  // four at most: the person's own rule goes through "Other" (then `ppc ask <standard> --details "..."`)
  const now = standardsOf(model).find((x) => x.id === id && x.decision !== 'pending');
  const current = now ? ` Now: ${describeAnswer(now)} (changing it keeps this in its history).` : '';
  return { questions: [{ question: `${spec.title}: how should this project handle it?${current} Choose Other to describe your own rule or tool.`, header: spec.title.slice(0, 12), multiSelect: false, options: [...kept, options[3] ?? { label: 'Not yet', description: 'Nothing is decided; it waits for you' }] }] };
}

/**
 * The panel question for a role's tool. With no tool named, the choices that need none (not needed, not yet): a tool is named through
 * Other, and the agent comes back with it. With one, a confirmation that carries the exact command and what pp-suite found on this
 * machine (`installed`: true, false, or undefined when nobody looked). The name the agent brings is its own suggestion, never verified.
 */
function askTool(model, id, { tool, kind, source, pinned, access, accessReason, installed, check, knownInstalled }) {
  if (!model.blueprint) return null;
  const role = ROLES.find((r) => r.id === id);
  const stands = (model.tools?.data.tools ?? []).find((e) => e.role === id && e.decision !== 'pending');
  const header = role.title.slice(0, 12);
  const No = { label: 'No', description: 'Nothing is decided; it waits for you' };
  if (tool === undefined) {
    const now = stands ? ` Now: ${decisionWords(stands)} (deciding again keeps this in its history).` : '';
    const k = role.known;
    const known = k ? ` One known option is ${k.name} (${k.kind}, ${k.source}, ${k.pinned}), read by pp-suite at that version; pp-suite never installs it, and you decide.${k.about ? ` ${k.about}` : ''}${knownInstalled === true ? ' It is on this machine.' : knownInstalled === false ? ` It is not on this machine: install it with ${k.install.map((c) => `\`${c}\``).join(' then ')}, and restart the session.` : ''}` : '';
    const use = k ? [choose(`Use ${k.name}`, `ppc decide-tool ${id} --adopt ${k.name} --kind ${k.kind} --source ${k.source} --pinned ${k.pinned}`, `Recorded in .sddpp/tools.yaml with your name and the date; the slices that call for ${role.title.toLowerCase()} will name it`)] : [];
    return { questions: [{ question: `${role.title}: does this project need a tool for it?${now}${known} To use ${k ? 'another' : 'one'}, choose Other and name it; the agent then puts it here to confirm.`, header, multiSelect: false, options: [
      ...use,
      choose('Not needed', `ppc decide-tool ${id} --not-needed --reason "${NOT_NEEDED_REASON}"`, `Recorded as not needed for ${role.title.toLowerCase()}, with your name and the date; you can decide again later`),
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' }] }] };
  }
  const named = toolFromFlags({ adopt: tool, kind, source, pinned, access, accessReason, check }, (message) => {
    throw new DecisionError(message);
  });
  if (named.source) named.source = carriedValue('--source', named.source, { min: 3, max: 300 });
  if (named.access_reason) named.access_reason = carriedValue('--access-reason', named.access_reason, { min: 5, max: 200 });
  const has = toolsIn(stands);
  if (has.some((t) => JSON.stringify(t) === JSON.stringify(named))) return null;
  const others = has.filter((t) => !sameTool(t, named));
  const command = ['ppc decide-tool', id, '--adopt', named.name, '--kind', named.kind, named.source && `--source "${named.source}"`, named.pinned && `--pinned ${named.pinned}`, named.access && `--access ${named.access}`, named.access_reason && `--access-reason "${named.access_reason}"`, named.check && `--check-command "${named.check}"`].filter(Boolean).join(' ');
  const facts = [
    installed === true ? `It is on this machine.` : installed === false ? `pp-suite did not find it on this machine: the agent named it from its own knowledge, which pp-suite did not verify. You would install it first, then restart the session.` : '',
    named.source ? `Source: ${named.source}${named.pinned ? `, ${named.pinned}` : ''}.` : named.pinned ? `Pinned: ${named.pinned}.` : '',
    named.access === 'read-only' ? 'It may only read.' : named.access === 'read-write' ? `It may change things: ${named.access_reason}.` : '',
    named.check ? `Checked by: ${named.check} (ppc tools --run-checks runs it).` : 'No check: nothing will show it can do its job here.',
  ].filter(Boolean).join(' ');
  const now = stands ? ` Now: ${decisionWords(stands)} (changing it keeps this in its history).` : '';
  return { questions: [{ question: `Use ${named.name} (${named.kind}) for ${role.title.toLowerCase()} in this project?${now} ${facts}`.trim(), header, multiSelect: false, options: [
    ...(others.length ? [choose('Yes, use it too', `${command} --add`, `It is added to ${others.map((t) => t.name).join(', ')}. With several tools for one job, the agent has to choose among them`)] : []),
    choose(others.length ? 'Yes, use it instead' : 'Yes, use it', command, 'Recorded in .sddpp/tools.yaml with your name and the date; the slices that call for this role will name it'),
    No] }] };
}

/**
 * Decision C: every role that slices call for and nobody decided, in ONE question. With no proposals: none of them needed, one by one, or
 * not yet. With `use` ("role=kind:name,..."), the agent's proposals in one confirmation, each saying whether pp-suite found the tool on this
 * machine (`inventory`; nothing is claimed when nobody looked). The names are the agent's own suggestions, never verified.
 */
function askTools(model, { use, inventory }) {
  if (!model.blueprint) return null;
  const No = { label: 'No', description: 'Nothing is decided; it waits for you' };
  if (use === undefined) {
    const left = undecidedRoles(model);
    if (!left.length) return null;
    const ids = left.map((x) => x.role.id);
    const words = left.map(({ role, slices }) => `${role.id} (${slices.slice(0, 3).join(', ')}${slices.length > 3 ? ` and ${slices.length - 3} more` : ''})`).join('; ');
    return { questions: [{ question: `Slices call for a tool in ${ids.length === 1 ? 'one role' : `${ids.length} roles`} and nobody decided: ${words}. Does this project use a tool for ${ids.length === 1 ? 'it' : 'them'}? To name one, choose Other and say which; the agent proposes from what you have.`, header: 'Tools', multiSelect: false, options: [
      choose(ids.length === 1 ? 'It is not needed' : 'None of them is needed', `ppc decide-tool --roles ${ids.join(',')} --not-needed --reason "${NOT_NEEDED_REASON}"`, `Recorded as not needed, with your name and the date; ppc next stops asking, and you can decide ${ids.length === 1 ? 'it' : 'any of them'} again later`),
      { label: 'One by one', description: 'Nothing is decided yet; each role is asked on its own, with the tool the agent proposes for it' },
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' }] }] };
  }
  const items = parseUse(use, (message) => {
    throw new DecisionError(message);
  });
  const canonical = items.map(({ role, tool }) => `${role}=${tool.kind}:${tool.name}${tool.access ? `:${tool.access}` : ''}`).join(',');
  const lines = items.map(({ role, tool }) => {
    const found = inventory ? (hasTool(inventory, tool.kind, tool.name) ? 'on this machine' : 'did not find it on this machine: the agent named it from its own knowledge, which pp-suite did not verify; install it first, then restart the session') : '';
    return `${role}: ${tool.name} (${tool.kind}${tool.access ? `, ${tool.access}` : ''})${found ? `, ${found}` : ''}`;
  });
  return { questions: [{ question: `Use these tools in this project? ${lines.join('; ')}.`, header: 'Tools', multiSelect: false, options: [
    choose('Yes, use them', `ppc decide-tool --use "${canonical}"`, 'Each is recorded with your name and the date; the slices that call for those roles will name them'),
    No] }] };
}

// Why a question is asked, said in the question itself: the person may see only the panel. Found in the first real project: a tool
// role asked with no word on what it was for got a question back instead of an answer, twice, and three debts were scheduled into a
// slice that could not pay them, because when they fell due was in the entries and not in the question. Built from the model only.
const sentence = (text) => {
  const one = oneLine(String(text ?? '')).trim();
  return one && !/[.!?]$/.test(one) ? `${one}.` : one;
};
const firstSentence = (text) => sentence(/^(.*?[.!?])(\s|$)/.exec(oneLine(text ?? '').trim())?.[1] ?? text);
const roleWhy = (role, slices) => `${role.id} is for ${role.for}. ${slices.length ? `It is asked because of ${slices.slice(0, 3).join(', ')}${slices.length > 3 ? ` and ${slices.length - 3} more` : ''}: ${role.why}.` : `It applies when ${role.why.replace(/^it /, 'a slice ')}.`}`;
const debtWhy = (e) => [e.cost_of_delay ? `Waiting costs ${e.cost_of_delay.level}: ${sentence(e.cost_of_delay.rationale)}` : '', e.trigger ? `It falls due: ${sentence(e.trigger)}` : ''].filter(Boolean).join(' ');

function whyOf(model, id, header, { budgetReason, mutationReason, testsReason, payIn, addComponent }) {
  const role = ROLES.find((r) => r.id === id);
  if (id === 'tools') return undecidedRoles(model).map(({ role: r, slices }) => roleWhy(r, slices)).join(' ');
  if (role) return roleWhy(role, undecidedRoles(model).find((x) => x.role.id === id)?.slices ?? []);
  if (header === 'Review') return 'A review looks at the whole as a person meets it, against a rubric, and proposes what it finds as debt for you to decide; it holds nothing up.';
  if (header === 'Outside test') return 'Someone who did not build it meets it without knowing how it should work, and finds what the builder no longer sees.';
  if (id === 'reread') {
    const behind = behindDesign(model).here.map((s) => s.data);
    return `${behind.map((s) => `${s.id} was planned against revision ${s.blueprint_revision}`).join(', ')}; the design is now revision ${model.blueprint.data.revision}. A slice planned against an older design may build what the design no longer says.`;
  }
  if (testsReason !== undefined) return 'What fails now may fail for whoever uses it. With the exception the slice closes, the reason stays in its audit, and the failing tests are debt you approved.';
  if (budgetReason !== undefined || mutationReason !== undefined) return 'Without it the slice does not close; with it, the slice closes whole and the reason stays in its audit for whoever reads it later.';
  if (addComponent !== undefined) return `A slice may change only the files of the components it lists, and this work needs ${addComponent}.`;
  const slice = model.slices.find((s) => s.data.id === id)?.data;
  if (header === 'Slice') return `Approving it lets the build start, and it is built to what its card says it does and does not do (ppc show ${id}).${overBudget(model, slice) ? ` It is estimated at ${slice.estimate.production_lines} production lines, over the budget of ${budgetOf(model)}: split it first, or its close will need an exception.` : ''}`;
  if (header === 'Glance') {
    const n = lookAt(model, slice).length;
    return `You are the first person to meet what was built, the way a user will; ppc show ${id} lists ${n} thing${n === 1 ? '' : 's'} to look at.`;
  }
  if (header === 'Red tests') return 'Once approved, the tests are locked: the code is written to pass them, and they cannot change while it is.';
  const debt = debtEntries(model).find((e) => e.id === id);
  if (debt && payIn !== undefined) return `${debtWhy(debt)} ${payIn} can pay it only if that can be met while it is built; if it needs another machine or a design change, choose Not yet.`.trim();
  if (debt) return debtWhy(debt) || null;
  if (header === 'Screen') return 'Once approved, it is the reference every slice on this screen is built and checked against.';
  const change = model.changeRequests.find((c) => c.data.id === id);
  if (change) {
    const problem = section(change.body, 'Problem');
    return problem ? `The problem it answers: ${firstSentence(problem)}` : null;
  }
  return null;
}

export function askFor(model, id, options = {}) {
  const asked = questionFor(model, id, options);
  const first = asked?.questions?.[0];
  if (!first) return asked;
  const why = whyOf(model, id, first.header, options);
  return why ? { ...asked, questions: [{ ...first, question: `${first.question} Why: ${why}` }, ...asked.questions.slice(1)] } : asked;
}

/** The panel question for what Gitleaks found and may not be a secret. That it is real goes first: letting one out cannot be undone. */
export function askSecret(id, reason) {
  const problem = secretProblem(id);
  if (problem) throw new DecisionError(`--secret: ${problem}`);
  if (reason === undefined) throw new DecisionError('--reason: say why it is not a secret');
  const [commit, file, rule, line] = id.split(':');
  return { questions: [{
    question: `${file}, line ${line} (commit ${commit.slice(0, 7)}) looks like a secret (${rule}). Is it one? Why: whoever reads the repository can use it, and taking it back afterwards is not possible. The reason proposed: "${reason.trim()}"`,
    header: 'Secret', multiSelect: false, options: [
      { label: 'It is real, or I am not sure', description: 'Nothing is pushed; it comes out of the commit first' },
      choose('It is not a secret', `ppc allow-secret "${id}"${carried('--reason', reason)}`, 'Recorded in .gitleaksignore with your name; it does not stop a push again'),
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ],
  }] };
}

/** The panel question that starts a deploy or goes back. The deploy names its commit, so what runs is what the person read about. */
function askRelease(model, id) {
  const { problem, question, commit } = id === 'deploy' ? deployQuestion(model.root, model) : rollbackQuestion(model.root, model);
  if (problem) throw new DecisionError(problem);
  const yes = id === 'deploy'
    ? choose('Yes, deploy it', `ppc deploy ${short(commit)}`, 'It runs now, and how it ends is recorded with your name')
    : choose('Yes, go back', 'ppc rollback', 'It runs now, and how it ends is recorded with your name');
  return { questions: [{ question, header: id === 'deploy' ? 'Deploy' : 'Go back', multiSelect: false, options: [yes, { label: 'Not yet', description: 'Nothing runs; what is in service stays as it is' }] }] };
}

/**
 * The ways to approve a slice to start. A high-risk one that would follow the light cycle offers both, strict first: the risk is approved
 * with the slice, in the same question, and which cycle it follows is the person's.
 */
function startsOf(model, slice, words, flags, description) {
  if (!slice.risk || !CYCLE_TYPES.includes(slice.type) || modeOf(model.blueprint?.data, slice) === 'strict') return [choose(words, `ppc approve ${slice.id}${flags}`, description)];
  return [
    choose(`${words}, strict cycle (recommended)`, `ppc approve ${slice.id}${flags} --mode strict`, `${description}. You approve its tests before the code is written, and they are locked while it is`),
    choose(`${words}, light cycle`, `ppc approve ${slice.id}${flags} --mode light`, `${description}. Tests and code are written together, and you are not asked about the tests`),
  ];
}
const riskWords = (slice) => (slice.risk ? ` It is planned as high risk (${riskOf(slice)}).` : '');

/** The question that offers mutation testing before a high-risk slice closes. It never holds the close up. */
function askMutation(model, slice) {
  if (!slice) throw new DecisionError('--mutation goes with a slice: ppc ask SL-… --mutation');
  if (slice.status !== 'in_progress' || slice.phase === 'red') return null;
  if (!slice.risk) throw new DecisionError(`${slice.id} is not planned as high risk, so it is not offered; to run it anyway: ppc mutation --slice ${slice.id}`);
  const bp = model.blueprint?.data;
  if (bp?.budgets?.min_mutation_score !== undefined) throw new DecisionError('this project has a mutation gate (budgets.min_mutation_score): ppc finish runs it by itself');
  const own = mutationStandard(model);
  if (own?.decision === 'not_needed') throw new DecisionError(`the person turned mutation testing off for this project (${own.decided_by}, ${own.decided_on}): do not offer it. To turn it on: ppc ask mutation`);
  if (own?.decision === 'adopt') throw new DecisionError(`the person already said yes for every high-risk slice (${own.decided_by}, ${own.decided_on}): run it, without asking: ppc mutation --slice ${slice.id}`);
  const { generated, tests } = globsOf(model);
  const files = sliceProductionFiles(model.root, sliceCommits(model.root, slice).map((sha) => ({ sha })), generated, tests, { any: Boolean(mutationCommand(model)) });
  if (!files.length) throw new DecisionError(`${slice.id} has no committed file in a language ppc can measure (${MUTATORS.flatMap((m) => m.languages).join(', ')}). Say so in the audit: how much its tests notice is not known`);
  const lacks = groupFiles(model.root, files).groups.map((g) => g.tool.ready(join(model.root, g.place)));
  if (lacks.every(Boolean)) throw new DecisionError(`${[...new Set(lacks)].join('; ')}. Ask the person whether this project measures its tests (ppc ask mutation); if they leave it, say so in the audit: how much its tests notice is not known`);
  const last = lastRun(model.root);
  const time = last ? `The last time it took ${howLong(last.seconds)} for ${last.files} file${last.files === 1 ? '' : 's'}.` : 'It has not run here yet, so how long it takes is not known: it runs the tests many times, and may take many minutes.';
  return { questions: [{ question: `${slice.id} "${slice.title}" is high risk (${riskOf(slice)}). Before it closes, check that its tests would notice a fault? Mutation testing puts small faults in its ${files.length} file${files.length === 1 ? '' : 's'}, one at a time, and says which ones no test notices. ${time}`, header: 'Mutation', multiSelect: false, options: [
    choose('Yes, run it', `ppc mutation --slice ${slice.id}`, 'What no test notices is told to you in plain words, to add a test or leave it as debt'),
    { label: 'No, close without it', description: 'The slice closes the same, and its audit has no mutation score' },
  ] }] };
}

/** The question that turns the scanner of the code on: what it sends, what it does with what it finds, and what it does not do. */
function askCodeScanner(model, name) {
  if (name !== 'semgrep') throw new DecisionError('--code-scanner: semgrep is the one there is');
  const own = standardsOf(model).find((x) => x.id === 'security');
  if (own?.decision !== 'adopt') throw new DecisionError('--code-scanner: security is not adopted yet; decide it first (ppc ask security)');
  if (own.code_scanner) return null;
  return { questions: [{ question: 'Have the CI look for faults in the project\'s own code with Semgrep? It reads the code by fixed rules, in the CI only, and takes a few minutes of it at each push. Its rules come from semgrep.dev at each run, under their own licence; the code is not sent. It never stops anything: what is new is put to you, and it is wrong at times.', header: 'Semgrep', multiSelect: false, options: [
    choose('Yes, turn it on', 'ppc decide-standard security --code-scanner semgrep', 'Recorded with your name; ppc init then writes its workflow'),
    { label: 'No', description: 'Nothing changes; secrets, dependencies and the review of each slice go on as they are' }] }] };
}

function questionFor(model, id, { command, codeScanner, mutation, noMeasure, redFiles, budgetReason, mutationReason, testsReason, payIn, pays, addComponent, changeTests, details, measure, tools, addTool, tool, kind, source, pinned, access, accessReason, installed, use, inventory, check, knownInstalled, redHead, note, deploy, verify, rollback, ready, errors, alerts } = {}) {
  if (id === 'deploy' || id === 'rollback') return askRelease(model, id);
  if (id === 'delegate') return askStop(model);
  if (id === 'small-debt') return askSmallDebt(model);
  if (id === 'tools') return askTools(model, { use, inventory });
  if (ROLES.some((r) => r.id === id)) return askTool(model, id, { tool, kind, source, pinned, access, accessReason, installed, check, knownInstalled });
  if (codeScanner !== undefined) {
    if (id !== 'security') throw new DecisionError('--code-scanner goes with security: ppc ask security --code-scanner semgrep');
    return askCodeScanner(model, codeScanner);
  }
  if (id === 'standards' || BY_ID.has(id)) return askStandards(model, id, details, { measure, tools, addTool, noMeasure: noMeasure || undefined }, { deploy, verify, rollback, ready, errors, alerts }, command);
  if (id === 'review' || /^CAP-\d{3}$/.test(id)) return askReview(model, id);
  if (/^RV-\d{3,}$/.test(id)) {
    if (!pendingOutside(model).some((r) => r.id === id)) return null;
    return { questions: [{ question: `Did someone other than you try what ${id} reviewed? It is your decision who, and whether; skipping it holds nothing up.`, header: 'Outside test', multiSelect: false, options: [
      choose('Yes, someone tried it', `ppc outside ${id}`, 'Recorded with your name and the date; add --note in the terminal if you want to say who and how it went'),
      choose('I will not do this one', `ppc outside ${id} --skip`, 'Recorded as skipped, with your name and the date; it is not asked again for this review'),
      { label: 'Not yet', description: 'Nothing is recorded; it stays waiting for you' },
    ] }] };
  }
  if (id === 'reread') {
    const behind = behindDesign(model).here.map((s) => s.data);
    if (!behind.length) return null;
    return { questions: [{ question: `The design changed after ${behind.length} slice${behind.length === 1 ? ' was' : 's were'} planned (${behind.map((s) => s.id).join(', ')}). Did you read what changed, and do they still fit?`, header: 'Design', multiSelect: false, options: [choose('Yes, I read it', `ppc reread ${behind.map((s) => s.id).join(' ')}`, 'The slices count as planned against the current design, and the warning goes away'), ...SAY_NO] }] };
  }
  const slice = model.slices.find((s) => s.data.id === id)?.data;
  if (mutation) return askMutation(model, slice);
  if ([budgetReason, mutationReason, testsReason].some((x) => x !== undefined)) {
    // An exception to a rule is recorded by `ppc finish`; the reason is the one the agent proposes and the person sees in full.
    const flags = carried('--budget-reason', budgetReason) + carried('--mutation-reason', mutationReason) + carried('--tests-reason', testsReason);
    if (slice?.status !== 'in_progress') return null;
    const what = [budgetReason && `the size budget ("${budgetReason.trim()}")`, mutationReason && `the mutation score ("${mutationReason.trim()}")`, testsReason && `the tests, which fail ("${testsReason.trim()}")`].filter(Boolean).join(' and ');
    return { questions: [{ question: `${id} "${slice.title}" can close only with an exception to ${what}. Record it?`, header: 'Exception', multiSelect: false, options: [
      ...(testsReason ? [{ label: 'Fix them now (recommended)', description: 'It stays open until the tests pass' }] : []),
      choose('Yes, record the exception', `ppc finish ${id} --audit ${AUDIT_INPUT}${flags}`, testsReason ? 'The slice closes with failing tests: the reason is recorded and they stay as debt, approved with this answer' : 'The slice closes, with this reason recorded in its audit'),
      ...(testsReason ? [] : [{ label: 'No', description: 'It stays open: split it, or change the code until it fits' }]),
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  if (slice && addComponent !== undefined) {
    if (['done', 'dropped'].includes(slice.status) || slice.components.includes(addComponent)) return null;
    if (!model.blueprint?.data.components.some((c) => c.id === addComponent)) throw new DecisionError(`--add-component: unknown component ${addComponent}`);
    return { questions: [{ question: `${id} "${slice.title}" needs ${addComponent} too. Add it to the slice?`, header: 'Slice', multiSelect: false, options: [
      choose(`Yes, add ${addComponent}`, `ppc widen ${id} --component ${addComponent}`, `The slice may change ${addComponent}'s files; the design does not change`),
      { label: 'No', description: 'The slice stays as it is: the work is done without that component, or the slice is split' },
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  if (slice && changeTests !== undefined) {
    const closed = slice.status === 'done' && Boolean(slice.red_approved_at); // whether the main branch has it is not in the model (reopenProblem)
    if (!closed && (slice.status !== 'in_progress' || !['red', 'green', 'refactor'].includes(slice.phase)) || !['skeleton', 'feature', 'fix'].includes(slice.type)) return null;
    const words = carriedValue('--change-tests', changeTests, { min: 10, max: 600 });
    // the words travel in a command between double quotes, after the ` — ` of an option
    if (/[`$\\—]/.test(words)) throw new DecisionError('--change-tests: it cannot contain a backtick, $, a backslash or a long dash; reword it');
    const reopen = slice.phase !== 'red';
    return { questions: [{ question: `${reopen ? `Reopen the approved tests of ${id} "${slice.title}"` : `Send the tests of ${id} "${slice.title}" back`} to change this: "${words}"?`, header: 'Red tests', multiSelect: false, options: [
      choose(reopen ? 'Yes, reopen them' : 'Yes, send them back', `ppc change-tests ${id} --reason "${words}"`, `They are changed and you are asked to approve them again${reopen ? '; the code written so far stays' : ''}`),
      { label: 'No', description: `The tests stay as they are${reopen ? ', approved and locked' : ''}` },
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  if (pays !== undefined && slice?.status !== 'planned') throw new DecisionError(`--pays applies to a planned slice, approved together with the debt it pays${slice ? ` (${id} is ${slice.status})` : ''}`);
  if (slice?.status === 'planned') {
    const already = paidBy(model, slice).map((e) => e.id);
    const also = already.length ? ` It also pays ${already.join(', ')}.` : '';
    if (pays !== undefined) {
      const { problem, entries } = paysWith(model, slice, pays);
      if (problem) throw new DecisionError(problem);
      const them = entries.map((e) => `${e.id} "${e.title}"`).join(' and ');
      return { questions: [{ question: `Approve ${id} "${slice.title}" to start, and pay ${them} with it?${also}${riskWords(slice)}`, header: 'Slice', multiSelect: false, options: [
        ...startsOf(model, slice, 'Yes, approve both', ` --pays ${entries.map((e) => e.id).join(',')}`, 'It becomes ready, and the build can start; when it closes, its audit says whether the debt was paid'), ...SAY_NO] }] };
    }
    return { questions: [{ question: `Approve ${id} "${slice.title}" to start?${also}${leftOutWords(model, id)}${riskWords(slice)}`, header: 'Slice', multiSelect: false, options: [...startsOf(model, slice, 'Yes, approve it', '', 'It becomes ready, and the build can start'), ...offerFor(model, id), ...SAY_NO] }] };
  }
  if (slice?.status === 'done' && !slice.glanced_by) {
    return { questions: [{ question: `Did you look at what ${id} "${slice.title}" built, as a user would meet it?`, header: 'Glance', multiSelect: false, options: [
      choose('Yes, I looked at it', `ppc glance ${id}`, 'Recorded with your name and the date; nothing else changes'),
      choose('I will not look at this one', `ppc glance ${id} --skip`, 'Recorded as skipped, with your name and the date; it is not asked again'),
      { label: 'Not yet', description: 'Nothing is recorded; it stays waiting for you' },
    ] }] };
  }
  if (slice?.status === 'in_progress' && slice.phase === 'red') {
    const files = redFiles?.length ? ` (${redFiles.join(', ')})` : '';
    const changed = changedSince(model, slice);
    const since = changed ? ` You asked: "${changed.reason}". Changed since then: ${changed.files}.` : '';
    return { questions: [{ question: `Do the red tests of ${id}${files} say what you want? They are the specification.${since}${note ? ` ${note}` : ''}`, header: 'Red tests', multiSelect: false, options: [
      // the answer names the slice and the commit the person saw, so it cannot be spent on another slice's tests, nor on these once they change (PAR-33)
      choose('Yes, approve the tests', `ppc approve ${id}${redHead ? ` --red ${redHead}` : ''}`, 'The tests are locked and the code is written to pass them (green)'), ...SAY_NO] }] };
  }
  const debt = model.debt.flatMap((d) => d.data.entries).find((e) => e.id === id);
  if (debt && payIn !== undefined) {
    // The slice that will pay it, proposed by the agent: offered in place of "pay it later", which leaves debt tied to no slice.
    const payer = model.slices.find((s) => s.data.id === payIn)?.data;
    if (!payer) throw new DecisionError(`--pay-in: unknown slice ${payIn}`);
    if (!['proposed', 'open', 'scheduled'].includes(debt.status)) return null;
    const problem = payProblem(payer, debt);
    if (problem) throw new DecisionError(`--pay-in: ${problem}`);
    if (debt.status === 'scheduled') {
      if (debt.paid_by === payIn) return null;
      return { questions: [{ question: `Move ${id} "${debt.title}" from ${debt.paid_by} to ${payIn} "${payer.title}"?`, header: 'Debt', multiSelect: false, options: [
        choose(`Yes, ${payIn} pays it`, `ppc schedule-debt ${id} --slice ${payIn}`, `${debt.paid_by} no longer pays it; ${payIn} does, and its audit says whether it was paid`),
        { label: 'Not yet', description: `It stays with ${debt.paid_by}` },
      ] }] };
    }
    const pays = `${payIn} pays it: fixing it is part of that slice, and when it closes its audit says whether it was paid`;
    if (debt.status === 'open') {
      return { questions: [{ question: `Pay ${id} "${debt.title}" in ${payIn} "${payer.title}"?`, header: 'Debt', multiSelect: false, options: [
        choose(`Yes, ${payIn} pays it`, debt.settled_by_rule ? `ppc approve ${id} --pay-in ${payIn}` : `ppc schedule-debt ${id} --slice ${payIn}`, pays),
        { label: 'Not yet', description: 'It stays open, tied to no slice' },
      ] }] };
    }
    return { questions: [{ question: `What do we do with ${id} "${debt.title}"?`, header: 'Debt', multiSelect: false, options: [
      choose(`Pay it in ${payIn}`, `ppc approve ${id} --pay-in ${payIn}`, pays),
      choose('Live with it', `ppc approve ${id} --accept "${ACCEPT_REASON}"`, 'Accepted for good: it is recorded and will not be paid'),
      choose('Drop it', `ppc approve ${id} --drop --reason "${DROP_REASON}"`, 'Discarded: it was not a real debt'),
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  if (debt?.status === 'open') {
    // An open entry a later decision made moot can still be closed (F-D9); to tie it to a slice, ask with --pay-in.
    return { questions: [{ question: `${id} "${debt.title}" is open debt. Keep it open, live with it, or drop it?`, header: 'Debt', multiSelect: false, options: [
      choose('Live with it', `ppc approve ${id} --accept "${ACCEPT_REASON}"`, 'Accepted for good: it is recorded and will not be paid'),
      choose('Drop it', `ppc approve ${id} --drop --reason "${DROP_REASON}"`, 'Discarded: a later decision covers it, or it was not a real debt'),
      debt.settled_by_rule ? choose('Keep it open', `ppc approve ${id}`, 'It stays on the list, now by your decision') : { label: 'Keep it open', description: 'Nothing changes; it waits for a slice to pay it' },
    ] }] };
  }
  if (debt?.status === 'proposed' && debt.origin?.type === 'incident') {
    return { questions: [{ question: `${id} "${debt.title}" fails in service.${debt.origin.also?.length ? ` ${[debt.origin.ref, ...debt.origin.also].join(' and ')} are taken as one incident.` : ''} What do we do?`, header: 'Incident', multiSelect: false, options: [
      choose('Fix it', `ppc approve ${id}`, 'A fix slice is planned for it, with a test that reproduces it first; nothing is deployed without you'),
      choose('Live with it', `ppc approve ${id} --accept "${ACCEPT_REASON}"`, 'It is recorded with its reason, and it is not brought up again'),
      choose('It is not a fault', `ppc approve ${id} --drop --reason "${DROP_REASON}"`, 'Recorded as dropped, and it is not brought up again'),
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  if (debt?.status === 'proposed') {
    return { questions: [{ question: `What do we do with ${id} "${debt.title}"${debt.origin?.type === 'lesson' ? `, learned from ${debt.origin.ref}` : ''}?`, header: 'Debt', multiSelect: false, options: [
      choose('Pay it later', `ppc approve ${id}`, 'Open debt: it stays on the list, to be scheduled and paid'),
      choose('Live with it', `ppc approve ${id} --accept "${ACCEPT_REASON}"`, 'Accepted for good: it is recorded and will not be paid'),
      choose('Drop it', `ppc approve ${id} --drop --reason "${DROP_REASON}"`, 'Discarded: it was not a real debt'),
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  const shown = screenOf(model, id);
  if (shown) {
    if (screenApproved(model, shown)) return null;
    return { questions: [{ question: `Approve the mockup of ${id} "${shown.name}" (${shown.mockup}) as the reference the slices build to?`, header: 'Screen', multiSelect: false, options: [
      // the answer names the mockup the person saw: if it changes before the command runs, ppc approve refuses (F-D15)
      choose('Yes, approve it', `ppc approve ${id} --mockup ${String(model.uiFiles?.[shown.mockup] ?? '').slice(0, 12)}`, 'It becomes the reference: every slice on this screen is built and checked against it'), ...SAY_NO] }] };
  }
  const change = model.changeRequests.find((c) => c.data.id === id)?.data;
  if (change?.status === 'open') {
    // only a slice in progress is waiting for the answer; between slices nothing is paused
    const building = model.slices.some((s) => s.data.status === 'in_progress');
    return { questions: [{ question: `${id} "${change.title}": change the design as proposed?`, header: 'Change', multiSelect: false, options: [
      choose('Yes, accept it', `ppc decide-change ${id} --accept`, `The design is revised as proposed${building ? ', then the paused slice continues' : ''}`),
      choose('No, reject it', `ppc decide-change ${id} --reject --reason "${REJECT_REASON}"`, `The design stays as it is${building ? '; the slice goes on without the change' : ''}`),
      { label: 'Not yet', description: 'Nothing is decided; it waits for you' },
    ] }] };
  }
  return null;
}
