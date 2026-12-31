// One inbox for every folder (docs/parallel-plan.md, PAR-33): the decisions that wait in the main folder and in the folder of each slice, put to
// the person in one panel. Each option carries the folder it is for, so its answer serves there and nowhere else. It reads, and decides nothing.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { AUDIT_INPUT, askFor, redCommitFiles } from './decisions.mjs';
import { covers, situation } from './autonomy.mjs';
import { currentBranch, headSha } from './gitcheck.mjs';
import { git } from './gitmeasure.mjs';
import { INBOX_PANEL } from './inbox.mjs';
import { loadProject } from './load.mjs';
import { inboxOf, nextSteps } from './next.mjs';
import { paceFolder } from './pace.mjs';
import { lastChat } from './runfile.mjs';
import { buildFacts, changedTestsFacts, gitSubjects, looseRed } from './session.mjs';
import { sliceBranch } from './standards.mjs';
import { testGlobs } from './testpaths.mjs';
import { validateModel } from './validate.mjs';
import { folderRecord, otherWorktrees, slicesElsewhere } from './worktrees.mjs';

/** The commit the red tests are read at, as an answer names it. */
export const shortHead = (root) => headSha(root)?.slice(0, 12);

// what holds a chat up first, then what lets one start, then what a close leaves, then what only waits for a look
const ORDER = ['red', 'left', 'paused', 'delegate', 'slice', 'change', 'reread', 'screen', 'debt'];
function rank({ decision: d, model }) {
  const by = d.type === 'change' && model.changeRequests.find((c) => c.data.id === d.id)?.data.raised_by;
  const type = by && model.slices.some((s) => s.data.id === by && s.data.status === 'in_progress') ? 'paused' : d.type;
  return ORDER.includes(type) ? ORDER.indexOf(type) : ORDER.length;
}

// A question that nothing on disk says (an exception to a rule, one more component), left by a chat that has no panel: `ppc ask ... --leave`.
// In git's own folder for that worktree, like the seal.
const leftPath = (folder) => join(git(folder, ['rev-parse', '--absolute-git-dir']).trim(), 'sddpp/asked.json');
export function leave(folder, id, options) {
  mkdirSync(dirname(leftPath(folder)), { recursive: true });
  writeFileSync(leftPath(folder), `${JSON.stringify({ id, options })}\n`);
}
export const isLeft = (folder) => existsSync(leftPath(folder));
export const dropLeft = (folder) => rmSync(leftPath(folder), { force: true });
/** What a chat left and still can be asked, or null. */
function leftIn(folder, model) {
  try {
    const { id, options } = JSON.parse(readFileSync(leftPath(folder), 'utf8'));
    return askFor(model, id, options) ? { id, options } : null;
  } catch {
    return null; // none, or it no longer makes sense
  }
}

const UNFINISHED = 'The chat that wrote them did not finish, so some may be missing.';
function stepsIn(root, more = () => ({})) {
  const model = loadProject(root);
  if (!model.blueprint) return null;
  const errors = validateModel(model).filter((f) => f.severity === 'error');
  const facts = { branch: currentBranch(root), ...buildFacts(root, testGlobs(model.blueprint.data)), ...changedTestsFacts(root, model), ...more(model), elsewhere: slicesElsewhere(root) };
  const next = nextSteps(model, gitSubjects(root), errors, facts);
  return { model, errors, next, items: [...next.actions, ...next.changes, ...next.waiting.filter((a) => !a.inbox)].filter((a) => a.decision) };
}

/** The slice whose folder this is: the one `ppc parallel start` made it for, else the one of its branch, else the one in progress. */
export function sliceOf(folder, model) {
  const branch = currentBranch(folder);
  return folderRecord(folder)?.slice ?? model.slices.find((s) => sliceBranch(s.data.id) === branch)?.data.id ?? model.slices.find((s) => s.data.status === 'in_progress')?.data.id;
}

/** What waits in every folder of the project: { folder, slice, decision, what }, in the order it is asked. */
export function gather(root) {
  const main = paceFolder(root);
  const here = stepsIn(main, (model) => {
    const delegated = situation(model);
    return delegated ? { delegated } : {};
  });
  if (!here) return [];
  const inMain = new Set(here.model.debt.flatMap((d) => d.data.entries).map((e) => e.id)); // decided there or waiting there, it is not asked here
  // while a list is being built, another slice is not one more question; one of the list that has to be asked about is
  const list = here.next.delegated;
  const quiet = ({ decision: d }) => list?.state === 'building' && d.type === 'slice' && !list.left_out?.some((x) => x.id === d.id);
  const found = [...here.items.filter((a) => !quiet(a)), ...inboxOf(here.next)].map((a) => ({ folder: main, decision: a.decision, what: a.what, model: here.model }));
  const folders = [...new Set([resolve(root), ...otherWorktrees(root).map((w) => w.folder)])].filter((f) => f !== main);
  for (const folder of folders) {
    let there;
    try {
      there = stepsIn(folder, (model) => looseRed(folder, model));
    } catch {
      continue; // the folder was deleted without telling git, or a merge left it half written: its own chat says so
    }
    const id = there && sliceOf(folder, there.model);
    const slice = id && there.model.slices.find((s) => s.data.id === id)?.data;
    if (!slice) continue;
    // a copy of the plan is in every folder: only what is this slice's is asked here
    const own = there.items.filter(({ decision: d }) => (d.type === 'red' && d.id === id)
      || (d.type === 'change' && there.model.changeRequests.find((c) => c.data.id === d.id)?.data.raised_by === id)
      || (d.type === 'debt' && !inMain.has(d.id) && there.model.debt.flatMap((x) => x.data.entries).find((e) => e.id === d.id)?.origin?.ref === id));
    const red = own.findIndex(({ decision: d }) => d.type === 'red');
    const chat = red >= 0 ? lastChat(main, slice) : null;
    if (chat?.working) own.splice(red, 1); // more tests may come
    else if (chat && chat.how !== 'done') own[red] = { ...own[red], what: `${own[red].what}. ${UNFINISHED}`, note: UNFINISHED };
    // one of a list the person handed over starts by itself, now or once they look; it is asked only when the list does not cover it
    const free = slice.status === 'planned' ? covers(there.model, id) : {};
    if (slice.status === 'planned' && !there.errors.length && !free.list && !free.stopped) own.push({ decision: { type: 'slice', id }, what: `Read ${id} "${slice.title}" and approve it to start${free.why ? ` (it was in your list, but ${free.why})` : ''}` });
    const left = leftIn(folder, there.model);
    if (left) own.push({ decision: { type: 'left', id: left.id }, options: left.options, what: `Its chat asks: ${askFor(there.model, left.id, left.options).questions[0].question}` });
    found.push(...own.map((a) => ({ folder, slice: id, decision: a.decision, what: a.what, note: a.note, options: a.options, model: there.model })));
  }
  // a request a slice raised is decided in the folder of that slice, which is the one that waits for it
  const taken = new Set(found.filter((i) => i.slice && i.decision.type === 'change').map((i) => i.decision.id));
  return found.filter((i) => i.slice || !taken.has(i.decision.id)).sort((a, b) => rank(a) - rank(b) || (a.slice ?? '').localeCompare(b.slice ?? '')); // the rest stays as it came
}

/** How many decisions wait in the folders of slices, besides this one. */
export const waitingElsewhere = (root) => gather(root).filter((i) => i.slice && i.folder !== root).length;

/** A folder as an argument of a command run from `root`: '' for the same one. */
export function folderArg(root, folder) {
  const path = relative(resolve(root), folder);
  if (!path) return '';
  return /^[\w./-]+$/.test(path) ? ` ${path}` : ` "${path.replace(/["$`\\]/g, '\\$&')}"`;
}
const name = (d) => d.id ?? d.type;
/** The same question, with the folder in the command of each option: its answer serves there and nowhere else. */
function forFolder(q, root, folder) {
  const at = folderArg(root, folder);
  return at ? { ...q, options: q.options.map((o) => (o.label.includes(' — ppc ') ? { ...o, label: `${o.label.replace(`--audit ${AUDIT_INPUT}`, `--audit${folderArg(root, join(folder, AUDIT_INPUT))}`)}${at}` } : o)) } : q;
}
/** A question asked from another folder than the one it is about (`ppc ask <slice> --change-tests ... <folder>`). */
export const askedFrom = (asked, root, folder) => ({ ...asked, questions: asked.questions.map((q) => forFolder(q, root, folder)) });

/** Up to four questions for one panel, each option with the folder it is for; null when nothing can be asked. `read` shows each one first. */
export function askAll(root) {
  const questions = [];
  const read = [];
  let askable = 0;
  for (const { folder, decision, model, options, note } of gather(root)) {
    const asked = askFor(model, name(decision), options ?? { redFiles: redCommitFiles(folder, decision.id), redHead: shortHead(folder), note });
    if (!asked) continue;
    askable += asked.questions.length;
    if (questions.length + asked.questions.length > INBOX_PANEL) continue;
    const at = folderArg(root, folder);
    questions.push(...asked.questions.map((q) => ({ ...forFolder(q, root, folder), header: decision.type === 'delegate' ? q.header : name(decision).slice(0, 12) })));
    if (decision.type !== 'smalldebt') read.push(`ppc ${decision.type === 'delegate' ? 'ask' : 'show'} ${name(decision)}${at}`);
  }
  return questions.length ? { questions, remaining: askable - questions.length, read } : null;
}

export function renderAll(root) {
  const items = gather(root);
  if (!items.length) return 'Nothing waits for you in any folder.\n';
  const out = [`${items.length} ${items.length === 1 ? 'thing waits' : 'things wait'} for you, first what holds a chat up:`, ''];
  for (const { folder, decision, what } of items) out.push(`  ${name(decision)} in ${folder}`, `      ${what}`);
  out.push('', `To answer up to ${INBOX_PANEL} in one question panel: ppc ask inbox --all`);
  return `${out.join('\n')}\n`;
}
