import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Document, parse, parseDocument, stringify } from 'yaml';
import { loadProject } from './load.mjs';
import { validateModel, designFindings } from './validate.mjs';
import { sealBroken, sealBrokenMessage, writeSeal } from './seal.mjs';
import { blueprintChanges, checkGit, currentBranch, dirtyDesign, dirtyPaths, headSha, isInstalledPath, latestOf, measure } from './gitcheck.mjs';
import { git, isBookkeeping, resolve, sliceCommits } from './gitmeasure.mjs';
import { keepRun, runMutation, runThatStands, sliceProductionFiles } from './mutation.mjs';
import { heldBy } from './mutators/keep.mjs';
import { globsOf, lastRisky, mutationCommand, mutationWanted } from './mutationchoice.mjs';
import { modeOf, riskOf, testPolicy, PAYERS, payProblem, paysWith, testsOpen } from './policy.mjs';
import { claimedGlobs, generatedGlobs, testGlobs } from './testpaths.mjs';
import { overlapGroup, triage } from './additions.mjs';
import { nextSteps } from './next.mjs';
import { changedTestsFacts, gitSubjects } from './session.mjs';
import { behindDesign, folderRecord, mainBranch, slicesElsewhere, whereabouts } from './worktrees.mjs';
import { ROLES, TRIGGERS as TOOL_TRIGGERS, toolFromFlags, parseUse, adoptAnswer, decisionWords, sameTool, toolsIn } from './tools.mjs';
import { PACE_FILE, PACES, commandProblem, joinFrom, paceFolder, readPace, renderPace } from './pace.mjs';
import { AUTONOMY_FILE, covers, situation, small, writesDown } from './autonomy.mjs';
import { lock } from './lock.mjs';
import { readUses, toolsAccount } from './uses.mjs';
import { stepsAccount } from './steps.mjs';
import { EXCEPTION, placeEnv, runSuite } from './suite.mjs';
import { appendDebt, debtIdsTaken, nextDebtId } from './debtfile.mjs';
import { ASKED, PRODUCTION_COMMANDS, productionProblem, splitCommands, STANDARDS, BY_ID, CUSTOM, TRIGGERS, recommend, projectFacts, validChoice, mayBeNotNeeded, describeAnswer, branchAtStart, keepRef, mergeAtFinish, sliceBranch, squashes } from './standards.mjs';

// The slices that pay debt: a refactor slice changes structure, a fix slice behavior (often through a change request).
export { PAYERS } from './policy.mjs';

/** A refused transition. The message says why; nothing was changed. */
export class LifecycleError extends Error {}
const fail = (message) => {
  throw new LifecycleError(message);
};

const WORK_TYPES = ['skeleton', 'feature', 'fix'];
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;
const ACTIVE = '.sddpp/active.json';

/**
 * Strict work slices start in red; light ones build tests and code together; a refactor is all refactor;
 * a spike keeps the tests editable.
 */
export const initialPhase = (type, mode = 'strict') => (type === 'refactor' ? 'refactor' : mode === 'light' && WORK_TYPES.includes(type) ? 'build' : 'red');

// ── transactions: every transition changes .sddpp/ or nothing at all ──────────────
function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(join(dir, e.name), base) : [join(dir, e.name)]));
}
function snapshot(root) {
  return new Map(listFiles(join(root, '.sddpp')).map((f) => [f, readFileSync(f)]));
}
function restore(root, snap) {
  for (const f of listFiles(join(root, '.sddpp'))) if (!snap.has(f)) rmSync(f);
  for (const [f, content] of snap) {
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, content);
  }
}
export function transact(root, work) {
  // A state changed by another hand since the last transition is not a state to go on from (seal.mjs, R2).
  if (sealBroken(root)) fail(sealBrokenMessage(root));
  const snap = snapshot(root);
  try {
    const result = work();
    writeSeal(root);
    return result;
  } catch (error) {
    restore(root, snap);
    throw error;
  }
}

// ── helpers ───────────────────────────────────────────────────────────────────────
const describe = (findings) => findings.map((f) => `  ${f.rule} ${f.file}: ${f.message}`).join('\n');

export function loadValid(root, { allow = () => false } = {}) {
  const model = loadProject(root);
  const errors = validateModel(model).filter((f) => f.severity === 'error' && !allow(f));
  if (errors.length) fail(`the project is invalid, fix it first:\n${describe(errors)}${planFirst(errors)}`);
  return model;
}

/** When the only errors are capabilities with no slice (a design change added them), the way out is the plan, not a hunt for the fault. */
function planFirst(errors) {
  const ids = errors.map((e) => (e.rule === 'T06' ? /capability (CAP-\d+) has no slice/.exec(e.message)?.[1] : undefined));
  return ids.length && ids.every(Boolean) ? `\nPlan them first: /pp-plan ${ids.join(',')} (a design change that adds a capability is followed by its slices, then it is applied)` : '';
}

/** Edit one slice's frontmatter in place, keeping the body and the other fields as they were. */
export function editFrontmatter(root, file, mutate) {
  const abs = join(root, file);
  const match = FRONTMATTER.exec(readFileSync(abs, 'utf8'));
  const doc = parseDocument(match[1]);
  mutate(doc);
  // lineWidth 0 stops long values from being re-wrapped; no padding keeps `[a, b]` as the author wrote it.
  writeFileSync(abs, `---\n${doc.toString({ lineWidth: 0, flowCollectionPadding: false }).trimEnd()}\n---\n${match[2]}`);
}

function writeActive(root, slice, phase, extra = {}) {
  mkdirSync(join(root, '.sddpp'), { recursive: true });
  // The guard uses the standard library alone and reads no YAML, so `ppc` hands it the test files the blueprint declares.
  const declared = slice === null ? [] : testGlobs(loadProject(root).blueprint?.data);
  if (declared.length) extra = { ...extra, test_paths: declared };
  writeFileSync(join(root, ACTIVE), `${JSON.stringify({ slice, phase, ...extra })}\n`);
}

/** Write the live state again as it is, once an applied change request may have changed the `test_paths` the guard needs. */
export function refreshActive(root) {
  const { slice, phase, tests_open } = loadProject(root).active?.data ?? {};
  if (slice) writeActive(root, slice, phase, tests_open ? { tests_open } : {});
}

/** After a transition the project must still be valid; if it is not, the caller's transaction rolls back. */
export function ensureValid(root) {
  loadValid(root);
}

function inProgress(model) {
  const open = model.slices.filter((s) => s.data.status === 'in_progress');
  if (open.length === 0) fail('no slice is in progress; start one with `ppc start <slice>`');
  return open[0];
}

function requireCommitted(root) {
  let dirty;
  try {
    dirty = dirtyPaths(root);
  } catch {
    fail('this directory is not inside a git repository');
  }
  const fromInstall = dirty.length > 0 && dirty.every(isInstalledPath);
  if (dirty.length) fail(`there are uncommitted changes outside .sddpp/ and .architect/; commit them first:\n  ${dirty.slice(0, 8).join('\n  ')}${fromInstall ? '\nThese come from installing or updating pp-suite (ppc init --apply): commit them as their own chore(pp-suite) commit, then run this again.' : ''}`);
}

// ── transitions ───────────────────────────────────────────────────────────────────
/** One at a time in every folder: with a list handed over, two chats that ask for its last place at once cannot both have it. */
export function inTurn(root, work) {
  if (!headSha(root)) return transact(root, work);
  const release = lock(root, 'delegate', (pid) => `another chat is starting a slice now (process ${pid}); run this again`, { wait: 20000 });
  try {
    return transact(root, work);
  } finally {
    release();
  }
}
export function start(root, id) {
  return (existsSync(join(paceFolder(root), AUTONOMY_FILE)) ? inTurn : transact)(root, () => {
    const model = loadValid(root);
    const entry = model.slices.find((s) => s.data.id === id) ?? fail(`unknown slice ${id}`);
    const s = entry.data;
    // a slice of a list the person handed over starts without another approval, while the list holds (docs/autonomy-plan.md)
    const { list, why } = ['planned', 'ready'].includes(s.status) ? covers(model, id) : {};
    if (s.status !== 'ready' && !list) fail(`${id} is ${s.status}; only a ready slice (approved by a human) can start${why ? `. The person has to be asked about it: ${why}` : ''}`);
    const busy = model.slices.find((x) => x.data.status === 'in_progress');
    if (busy) fail(`${busy.data.id} is already in progress; finish it first (one slice at a time)`);
    const unfinished = (s.depends_on ?? []).filter((d) => model.slices.find((x) => x.data.id === d)?.data.status !== 'done');
    if (unfinished.length) fail(`${id} depends on unfinished ${unfinished.join(', ')}`);
    // Another chat may have it, in a worktree of its own (docs/parallel-plan.md, PAR-02).
    const taken = slicesElsewhere(root).get(id);
    if (taken?.status === 'in_progress') fail(`${id} is already in progress in ${taken.folder}: go on with it there, or start another slice here. If that work was abandoned: ppc stop ${id} there, while it has no commits${taken.removable ? `, or git worktree remove ${taken.removable}` : ''}`);
    if (taken?.status === 'prepared') fail(`${id} has a folder of its own, ${taken.folder}: start it there`);
    if (taken) fail(`${id} is already closed in ${taken.folder}: bring that branch in instead of building it again`);
    // A slice is checked against the blueprint: one changed since the last slice without a person's decision is not its design (R1).
    const undecided = blueprintChanges(model, root);
    if (undecided.length) fail(`the blueprint changed without a decision, so ${id} would be checked against a design nobody chose:\n${describe(undecided)}`);

    const mode = modeOf(model.blueprint.data, s);
    const phase = initialPhase(s.type, mode);
    editFrontmatter(root, entry.file, (doc) => {
      if (list) {
        doc.set('approved_by', list.decided_by);
        doc.set('approved_under', list.id);
      }
      doc.set('status', 'in_progress');
      doc.set('phase', phase);
      // Record the cycle that was applied, so a later change of the project default cannot rewrite this slice's history.
      if (WORK_TYPES.includes(s.type)) doc.set('mode', mode);
      // Where the slice began: C08 compares the design there with the design at its end (docs/enforcement.md, R1).
      const head = headSha(root);
      if (head) doc.set('started_at', head);
    });
    writeActive(root, id, phase, phase === 'refactor' && testsOpen(model, s) ? { tests_open: true } : {});
    ensureValid(root);
    const branch = branchAtStart(model.standards?.data?.standards, id, currentBranch(root));
    return { slice: id, phase, ...(branch ? { branch } : {}) };
  });
}

/**
 * Name the command that opens the real app: `app.check` in .architect/ui.md, and nothing else in the design. The audit of the first slice
 * with screens writes it, while the slice is in progress and the design is closed to the agent's own edits (docs/enforcement.md, R1).
 */
export function setAppCheck(root, command) {
  return transact(root, () => {
    const model = loadValid(root);
    if (!model.ui) fail('the design has no .architect/ui.md, so there is no app.check to name');
    const check = typeof command === 'string' ? command.trim() : '';
    if (check.length < 3) fail('give the command that opens the real app and saves a screenshot of each screen: ppc app-check "npm run ui-check"');
    editFrontmatter(root, model.ui.file, (doc) => doc.setIn(['app', 'check'], check));
    ensureValid(root);
    return { file: model.ui.file, app_check: check, text: `app.check in ${model.ui.file}: ${check}\nCommit it on its own: docs(design): app.check` };
  });
}

/**
 * Undo a start: a slice in progress with no commits of its own goes back to ready (found in the first real project, F-D13: a slice
 * started as the wrong type could only be undone with git in a terminal). Once it has commits, it is finished or changed instead.
 */
export function stop(root, id) {
  return transact(root, () => {
    const model = loadValid(root);
    const entry = model.slices.find((s) => s.data.id === id) ?? fail(`unknown slice ${id}`);
    if (entry.data.status !== 'in_progress') fail(`${id} is ${entry.data.status}, not in progress; there is nothing to stop`);
    const own = gitSubjects(root).filter((subject) => new RegExp(`^\\w+\\(${id}\\)`).test(subject) && !/^(docs|chore)\(/.test(subject));
    if (own.length) fail(`${id} already has commits (${own.slice(0, 3).join('; ')}); finish it, or change it with a change request, instead of stopping it`);
    const under = entry.data.approved_under; // the person approved the list and not this slice alone: the list says again whether it starts
    editFrontmatter(root, entry.file, (doc) => {
      doc.set('status', under ? 'planned' : 'ready');
      if (under) for (const field of ['approved_by', 'approved_under']) doc.delete(field);
      doc.delete('phase');
      doc.delete('mode');
      doc.delete('started_at');
      doc.delete('red_approved_at');
    });
    writeActive(root, null, null);
    ensureValid(root);
    return { slice: id, status: under ? 'planned' : 'ready' };
  });
}

/**
 * HUMAN ONLY: add a component to a slice that is not done (found in the first real project, F-D8: a slice missed a component its
 * work needed, and the only way to add it was a change request that raised the design's revision although the design did not
 * change). Which components a slice touches is part of the plan; the design only says which components exist.
 */
export function widen(root, id, component) {
  return transact(root, () => {
    const model = loadValid(root);
    const entry = model.slices.find((s) => s.data.id === id) ?? fail(`unknown slice ${id}`);
    const s = entry.data;
    if (!component) fail('--component <id> is required');
    if (!model.blueprint.data.components.some((c) => c.id === component)) fail(`unknown component ${component}; a component the design does not have is a change request`);
    if (s.components.includes(component)) fail(`${id} already lists ${component}`);
    if (['done', 'dropped'].includes(s.status)) fail(`${id} is ${s.status}; only a slice still to be built can be widened`);
    const components = [...s.components, component];
    editFrontmatter(root, entry.file, (doc) => doc.set('components', components));
    ensureValid(root);
    return { slice: id, components };
  });
}

/** A human approves a planned slice to start. The only way a slice becomes ready. */
export function approveSlice(root, id, by, { pays, mode } = {}) {
  if (mode !== undefined && !['light', 'strict'].includes(mode)) fail('--mode is light or strict: the cycle the slice follows');
  return transact(root, () => {
    if (!by || !by.trim()) fail('--by <name> is required: a human approves a slice to start');
    // a slice may already list in `pays` the debt being approved with it: that T10 error is what this resolves, as in scheduleDebt
    const named = pays === undefined ? [] : pays.split(',').map((x) => x.trim());
    const model = loadValid(root, { allow: (f) => f.rule === 'T10' && named.some((d) => f.message.startsWith(`${id} pays ${d},`)) });
    const entry = model.slices.find((s) => s.data.id === id) ?? fail(`unknown slice ${id}`);
    if (entry.data.status !== 'planned') fail(`${id} is ${entry.data.status}; only a planned slice can be approved`);
    if (mode !== undefined && !WORK_TYPES.includes(entry.data.type)) fail(`${id} is a ${entry.data.type} slice, which has no light or strict cycle: approve it without --mode`);
    const { problem, entries = [] } = pays === undefined ? {} : paysWith(model, entry.data, pays);
    if (problem) fail(problem);
    const own = slicesElsewhere(root).get(id);
    if (own?.status === 'prepared') fail(`${id} has a folder of its own, and is approved there: ${own.folder}`);
    for (const e of entries) {
      const register = model.debt.find((d) => d.data.entries.some((x) => x.id === e.id));
      setDebtFields(root, register, e.id, { status: 'scheduled', paid_by: id, ...(e.approved_by ? {} : { approved_by: by.trim(), settled_by_rule: undefined }) });
    }
    editFrontmatter(root, entry.file, (doc) => {
      doc.set('status', 'ready');
      doc.set('approved_by', by.trim());
      if (mode !== undefined) doc.set('mode', mode);
      const all = [...new Set([...(entry.data.pays ?? []), ...entries.map((e) => e.id)])];
      if (entries.length && all.length !== (entry.data.pays ?? []).length) doc.set('pays', all);
    });
    ensureValid(root);
    return { slice: id, status: 'ready', ...(mode ? { mode } : {}), ...(entries.length ? { pays: entries.map((e) => e.id) } : {}) };
  });
}

/**
 * Set fields of one entry of the debt register, changing only that entry's lines. Re-serializing the file would
 * restyle everything else in it (`[a]` becomes `[ a ]`), so the lines are edited as text: an existing field is
 * replaced where it stands, a new one is added at the end of the entry.
 */
function setDebtFields(root, register, id, fields) {
  const abs = join(root, register.file);
  const lines = readFileSync(abs, 'utf8').split('\n');
  const start = lines.findIndex((l) => new RegExp(`^\\s*- id:\\s*${id}\\s*$`).test(l));
  if (start === -1) fail(`${id} could not be located in ${register.file} to edit it`);
  const indent = /^(\s*)-/.exec(lines[start])[1];
  const pad = `${indent}  `;
  let end = start + 1;
  while (end < lines.length && !new RegExp(`^${indent}- `).test(lines[end]) && (lines[end].trim() === '' || lines[end].startsWith(pad))) end++;
  while (end > start + 1 && lines[end - 1].trim() === '') end--;
  for (const [key, value] of Object.entries(fields)) {
    const at = lines.slice(start, end).findIndex((l) => l.startsWith(`${pad}${key}:`));
    if (value === undefined) {
      // undefined removes the field (one line: the register keeps scalar fields on one line)
      if (at !== -1) {
        lines.splice(start + at, 1);
        end--;
      }
      continue;
    }
    const text = `${pad}${key}: ${stringify(value).trim()}`;
    if (at === -1) {
      lines.splice(end, 0, text);
      end++;
    } else lines[start + at] = text;
  }
  writeFileSync(abs, lines.join('\n'));
}

/**
 * HUMAN ONLY: decide on additions the design contains and the person did not ask for: keep them, or cut them.
 * `id` is one id or a list; the list is decided the same way. Additions that overlap cannot be decided one at a time
 * without a contradiction in between, so deciding one of a group of undecided overlapping additions is refused unless
 * all of them are named (or `alone` says it is on purpose). `acceptRecommended` decides every pending group whose
 * members were all recommended the same way (cut or keep) and leaves the rest to the person.
 * Cutting only records the decision; carrying it out in the design is a separate step.
 */
export function decideAddition(root, id, { decision, by, reason, acceptRecommended, alone, cut, keep } = {}) {
  if (!by || !by.trim()) fail('--by <name> is required (or set git config user.name): a person decides what stays in the design');
  if ((cut?.length || keep?.length) && !acceptRecommended) fail('--but-cut and --but-keep go with --accept-recommended; to decide only some additions, name them: ppc decide-addition <ADD-ID>... (--keep --reason <why> | --cut)');
  const file = '.architect/additions.yaml';
  const abs = join(root, file);
  if (!existsSync(abs)) fail('there is no .architect/additions.yaml');
  const original = readFileSync(abs, 'utf8');
  const doc = parseDocument(original);
  const items = doc.get('additions')?.items ?? [];
  const byId = new Map(items.map((i) => [i.get('id'), i]));
  const plain = items.map((i) => i.toJSON());
  const pending = (i) => i.get('decision') === 'pending';
  const decided = {};

  const apply = (item, outcome, why) => {
    item.set('decision', outcome);
    item.set('decided_by', by.trim());
    if (outcome === 'keep') item.set('reason', why);
    if (outcome === 'cut' && !item.get('non_goal')) item.set('non_goal', String(item.get('what')).trim());
  };
  const overlapping = (start) => overlapGroup(plain, start);

  let result;
  if (acceptRecommended) {
    // what the person named is decided first, and wins over the recommendation
    const named = [[cut ?? [], 'cut'], [keep ?? [], 'keep']];
    for (const [ids] of named) {
      for (const one of ids) {
        const item = byId.get(one) ?? fail(`unknown addition ${one}`);
        if (!pending(item)) fail(`${one} is already decided (${item.get('decision')})`);
      }
    }
    const both = (cut ?? []).filter((one) => (keep ?? []).includes(one));
    if (both.length) fail(`${both.join(', ')} is named both to cut and to keep`);
    if ((keep ?? []).length && (!reason || reason.trim().length < 5)) fail('keeping an addition needs a --reason of at least 5 characters: why it stays');
    // an overlapping group is decided in one command, so no half-decided state exists; a deliberate split is allowed
    const every = [...(cut ?? []), ...(keep ?? [])];
    for (const one of every) {
      const missing = overlapping(one).filter((g) => !every.includes(g));
      if (missing.length) fail(`${one} overlaps ${missing.join(', ')}, which you did not name. Name every member of an overlapping group in the same command, under --but-cut or --but-keep (they may differ: a split is a decision), so nothing is left half decided`);
    }
    for (const [ids, outcome] of named) {
      for (const one of ids) {
        apply(byId.get(one), outcome, reason?.trim());
        decided[one] = outcome;
      }
    }
    const { settled, needsPerson } = triage(items.map((i) => i.toJSON()));
    for (const { ids, action } of settled) {
      for (const g of ids) {
        apply(byId.get(g), action, byId.get(g).getIn(['recommendation', 'reason']));
        decided[g] = action;
      }
    }
    result = { decided, left_to_the_person: needsPerson.flatMap((group) => group.ids) };
  } else {
    if (!['keep', 'cut'].includes(decision)) fail('the decision must be keep or cut');
    const ids = Array.isArray(id) ? id : [id];
    for (const one of ids) {
      const item = byId.get(one) ?? fail(`unknown addition ${one}`);
      if (!pending(item)) fail(`${one} is already decided (${item.get('decision')})`);
    }
    if (!alone) {
      const missing = [...new Set(ids.flatMap(overlapping))].filter((g) => !ids.includes(g));
      if (missing.length) fail(`${ids.join(', ')} overlap${ids.length === 1 ? 's' : ''} ${missing.join(', ')}, which is undecided, so they cannot be decided one at a time without a contradiction in between. Decide them together: ppc decide-addition ${[...ids, ...missing].join(' ')} --${decision ?? 'cut'} ..., or pass --alone to decide only ${ids.join(', ')} on purpose`);
    }
    if (decision === 'keep' && (!reason || reason.trim().length < 5)) fail('keeping an addition needs a --reason of at least 5 characters: why it stays');
    for (const one of ids) apply(byId.get(one), decision, reason?.trim());
    result = Array.isArray(id) ? { additions: ids, decision } : { addition: id, decision };
  }

  writeFileSync(abs, doc.toString({ lineWidth: 0 }));
  const problems = validateModel(loadProject(root)).filter((f) => f.file === file && ['SCHEMA', 'PARSE'].includes(f.rule));
  if (problems.length) {
    writeFileSync(abs, original);
    fail(`the decision would leave additions.yaml invalid:\n${describe(problems)}`);
  }
  return result;
}

/**
 * HUMAN ONLY: say that the person read what changed in the design since the slices were planned. A change request raises the design
 * revision; nothing may update `blueprint_revision` of a slice but the reader saying they read it. `ids` names slices, `all` takes
 * every unfinished slice that is behind, except those open or closed in another worktree, which are reread there. Signs what it changes (who, when, which revision), and check-git's C15 asks for that signature.
 */
export function reread(root, { ids = [], all = false, by } = {}) {
  if (!by || !by.trim()) fail('no name to record: set one with `git config user.name "<your name>"` or pass --by <name>');
  const today = new Date().toISOString().slice(0, 10);
  return transact(root, () => {
    const model = loadValid(root);
    const revision = model.blueprint.data.revision;
    const { here: behind, elsewhere } = behindDesign(model);
    const apart = `${whereabouts(elsewhere)}: read it there, once this design is brought in`;
    let chosen;
    if (all) {
      chosen = behind;
      if (!chosen.length && elsewhere.length) fail(`nothing to read here: ${apart}`);
      if (!chosen.length) fail(`nothing to read: no unfinished slice is behind the design (revision ${revision})`);
    } else {
      if (!ids.length) fail(behind.length ? `say which: ${behind.map((s) => s.data.id).join(', ')}, or --all` : 'say which slices, or --all; none is behind the design right now');
      chosen = ids.map((id) => {
        const entry = model.slices.find((s) => s.data.id === id) ?? fail(`unknown slice ${id}`);
        if (['done', 'dropped'].includes(entry.data.status)) fail(`${id} is ${entry.data.status}: there is nothing left to plan against the design`);
        if (entry.data.blueprint_revision >= revision) fail(`${id} is already at the current revision (${revision})`);
        const other = elsewhere.find((e) => e.slice === id);
        if (other) fail(`${whereabouts([other])}: read it there, once this design is brought in; from here the two folders would change the same file`);
        return entry;
      });
    }
    for (const entry of chosen) {
      editFrontmatter(root, entry.file, (doc) => {
        doc.set('blueprint_revision', revision);
        doc.set('reread_by', by.trim());
        doc.set('reread_on', today);
        doc.set('reread_revision', revision);
      });
    }
    ensureValid(root);
    return { revision, reread: chosen.map((s) => s.data.id), ...(all && elsewhere.length ? { elsewhere } : {}) };
  });
}

/**
 * The short form of the approvals: `ppc approve [id]`. A slice id approves that slice to start (or its red tests, when it is in
 * progress in the red phase); a debt id decides the debt; with no id it takes the one decision `ppc next` is asking for, and
 * refuses to guess when there are several. A change request is decided with `ppc decide-change`, which needs accept or reject.
 */
export function approve(root, id, { by, accept, drop, reason, payIn, pays, mockup, red, mode } = {}) {
  if (!by || !by.trim()) fail('no name to record: set one with `git config user.name "<your name>"` or pass --by <name>');
  if (!id?.startsWith('SCR-') && mockup !== undefined) fail('--mockup applies to a screen: `ppc approve SCR-… --mockup <hash>`');
  if (mode !== undefined && !id?.startsWith('SL-')) fail('--mode applies to a slice: `ppc approve SL-… --mode strict`');
  if (mode !== undefined && red !== undefined) fail('--mode goes with approving a slice to start, not with its red tests');
  if (pays !== undefined) {
    if (!id?.startsWith('SL-')) fail('--pays applies to a slice: `ppc approve SL-… --pays DEBT-…`');
    if (red !== undefined) fail('--pays goes with approving a slice to start, not with its red tests');
    return approveSlice(root, id, by, { pays, mode });
  }
  if (mode !== undefined) return approveSlice(root, id, by, { mode });
  if (red !== undefined) {
    if (!id?.startsWith('SL-')) fail('--red applies to the red tests of a slice: `ppc approve SL-… --red <commit>`');
    return approveRed(root, by, { id, seen: red });
  }
  if (!id?.startsWith('DEBT-') && payIn !== undefined) fail('--pay-in applies to a debt entry: `ppc approve DEBT-… --pay-in SL-…`');
  // Options that mean something only for a debt entry are not ignored elsewhere: ignoring them would approve what the person meant to drop.
  if (!id?.startsWith('DEBT-') && (accept !== undefined || drop || reason !== undefined)) fail('--accept, --drop and --reason apply to a debt entry: name it with `ppc approve DEBT-… --drop`');
  if (id) {
    if (id.startsWith('SL-')) {
      const entry = loadValid(root).slices.find((s) => s.data.id === id);
      return entry?.data.status === 'in_progress' && entry.data.phase === 'red' ? approveRed(root, by) : approveSlice(root, id, by);
    }
    if (id.startsWith('DEBT-')) return approveDebt(root, id, { by, accept, drop, reason, payIn });
    if (id.startsWith('SCR-')) return approveScreen(root, id, by, { mockup });
    if (id.startsWith('CR-')) fail(`${id} is a change request: decide it with \`ppc decide-change ${id} --accept\` or \`--reject --reason <why>\``);
    fail(`${id} is not something to approve here: a slice (SL-…), a debt entry (DEBT-…) or a screen (SCR-…)`);
  }
  const model = loadValid(root);
  const next = nextSteps(model, gitSubjects(root), [], changedTestsFacts(root, model));
  // a slice whose red tests wait for a person comes first: it is the work in progress
  if (next.actions.some((a) => a.decision?.type === 'red')) return approveRed(root, by);
  const byId = new Map(model.slices.map((s) => [s.data.id, s.data]));
  const elsewhere = slicesElsewhere(root);
  const approvable = model.slices.map((s) => s.data).filter((s) => s.status === 'planned' && !elsewhere.has(s.id) && (s.depends_on ?? []).every((d) => byId.get(d)?.status === 'done'));
  if (approvable.length > 1) fail(`which one? ${approvable.map((s) => s.id).join(', ')}: name it with \`ppc approve <id>\``);
  if (!approvable.length) {
    const waiting = next.waiting.filter((a) => a.decision).map((a) => a.decision.id ?? a.decision.type);
    fail(`nothing is waiting for an approval right now${waiting.length ? `, except: ${waiting.join(', ')}; name one with \`ppc approve <id>\`` : ''}`);
  }
  return approveSlice(root, approvable[0].id, by);
}


/**
 * HUMAN ONLY: approve a screen's mockup (`.architect/ui.md`): record who approved it and the hash of the mockup, and of its image
 * when there is one, so a later change makes the approval stale (U05). The approved mockup is what the slices build to.
 */
export function approveScreen(root, id, by, { mockup: seen } = {}) {
  // A design decision, made before slices are planned as often as after: judged on the design's own rules (T06, "a capability
  // has no slice", fires on every project that has not planned yet).
  const designErrors = (model) => designFindings(validateModel(model)).filter((f) => f.severity === 'error');
  const model = loadProject(root);
  const invalid = designErrors(model);
  if (invalid.length) fail(`the design is invalid, fix it first:\n${describe(invalid)}`);
  const ui = model.ui ?? fail('there is no .architect/ui.md: run /pp-design ui first');
  const index = ui.data.screens.findIndex((s) => s.id === id);
  if (index === -1) fail(`unknown screen ${id} (screens: ${ui.data.screens.map((s) => s.id).join(', ')})`);
  const s = ui.data.screens[index];
  const mockup = model.uiFiles[s.mockup] ?? fail(`${id}: its mockup ${s.mockup} does not exist`);
  const image = s.image ? (model.uiFiles[s.image] ?? fail(`${id}: its image ${s.image} does not exist`)) : undefined;
  if (seen !== undefined && !mockup.startsWith(seen)) fail(`${id}: its mockup changed since you were asked (you saw ${seen}, it is now ${mockup.slice(0, 12)}); look at it again: ppc ask ${id}`);
  if (s.approved_by && s.mockup_sha256 === mockup && (!image || s.image_sha256 === image)) fail(`${id} is already approved by ${s.approved_by}, as it is now`);
  const abs = join(root, ui.file);
  const before = readFileSync(abs, 'utf8');
  editFrontmatter(root, ui.file, (doc) => {
    const node = doc.getIn(['screens', index]);
    node.set('approved_by', by.trim());
    node.set('mockup_sha256', mockup);
    if (image) node.set('image_sha256', image);
    else node.delete('image_sha256');
  });
  const after = designErrors(loadProject(root));
  if (after.length) {
    writeFileSync(abs, before);
    fail(`the approval would leave the design invalid:\n${describe(after)}`);
  }
  return { screen: id, approved_by: by.trim() };
}

/**
 * HUMAN ONLY: decide on a debt entry the AI proposed. Default: it becomes open (a real debt to pay);
 * `accept` records that it will be lived with, and why; `drop` discards it, optionally with the `reason`.
 */
export function approveDebt(root, id, { by, accept, drop, reason, payIn } = {}) {
  return transact(root, () => {
    if (payIn !== undefined && (accept !== undefined || drop)) fail('--pay-in keeps the debt to pay; it does not go with --accept or --drop');
    if (!by || !by.trim()) fail('--by <name> is required: a human decides on technical debt');
    if (accept !== undefined && drop) fail('use --accept <reason> or --drop, not both');
    if (accept !== undefined && accept.trim().length < 10) fail('--accept needs a reason of at least 10 characters');
    if (reason !== undefined && !drop) fail('--reason goes with --drop (to accept, the reason is the value of --accept)');
    if (reason !== undefined && reason.trim().length < 10) fail('--reason needs at least 10 characters');
    const model = loadValid(root);
    const register = model.debt.find((d) => d.data.entries.some((e) => e.id === id)) ?? fail(`unknown debt ${id}`);
    const entry = register.data.entries.find((e) => e.id === id);
    // An open entry can still be accepted or dropped (found in the first real project, F-D9: an entry a later decision covered
    // stayed open, because only a proposed one could be decided). Anything further along is decided already.
    // one that a list wrote down without asking is decided here for the first time, so it can also be left as it is
    if (entry.status === 'open' && !entry.settled_by_rule && accept === undefined && !drop) {
      if (payIn !== undefined) return { ...scheduleDebt(root, id, payIn), approved: false };
      fail(`${id} is already open; to change that: --accept "<why>", --drop --reason "<why>", or ppc schedule-debt ${id} --slice <slice>`);
    }
    if (!['proposed', 'open'].includes(entry.status)) fail(`${id} is ${entry.status}; only a proposed or open entry can be decided`);
    const status = accept !== undefined ? 'accepted' : drop ? 'dropped' : 'open';

    setDebtFields(root, register, id, { status, approved_by: by.trim(), settled_by_rule: undefined, ...(status === 'accepted' ? { accepted_reason: accept.trim() } : {}), ...(status === 'dropped' && reason !== undefined ? { dropped_reason: reason.trim() } : {}) });
    ensureValid(root);
    // Approved into the slice that pays it, in the same step: if that slice cannot pay it, the entry stays as it was.
    if (payIn !== undefined) return { ...scheduleDebt(root, id, payIn), approved: true };
    return { debt: id, status };
  });
}

/**
 * Assign an open debt (one a person approved) to the slice that pays it: a refactor slice (structure), a fix slice (behavior,
 * usually born from a change request) or a feature slice that touches the same component (the repair is part of its work, and its
 * audit says whether it was paid). Records the debt as scheduled and lists it in the slice's `pays`; for a fix or refactor slice
 * already done (it paid the debt before it was recorded), the debt is paid at once. A done feature slice is refused: it accounts
 * for its debt in its own audit.
 */
export function scheduleDebt(root, debtId, sliceId) {
  return transact(root, () => {
    // A slice that already lists this debt in `pays` (a refactor slice must list what it pays to be valid) is the plan being
    // written: its T10 error is what this command resolves (found in the first real project, F-D11).
    const model = loadValid(root, { allow: (f) => f.rule === 'T10' && f.message.startsWith(`${sliceId} pays ${debtId},`) });
    const register = model.debt.find((d) => d.data.entries.some((e) => e.id === debtId)) ?? fail(`unknown debt ${debtId}`);
    const debt = register.data.entries.find((e) => e.id === debtId);
    const target = model.slices.find((s) => s.data.id === sliceId) ?? fail(`unknown slice ${sliceId}`);
    const s = target.data;
    // A scheduled entry moves while the slice that was to pay it has not started (found in the first real project, F-D14: the
    // owner split that slice and the entry could not follow the part that pays it).
    const from = debt.status === 'scheduled' ? model.slices.find((x) => x.data.id === debt.paid_by) : undefined;
    if (debt.status === 'scheduled') {
      if (debt.paid_by === sliceId) fail(`${debtId} is already scheduled into ${sliceId}`);
      if (!from || !['planned', 'ready'].includes(from.data.status)) fail(`${debtId} is scheduled into ${debt.paid_by}, and ${debt.paid_by} is ${from?.data.status ?? 'unknown'}; it moves only while that slice has not started`);
      if (from.data.type === 'refactor' && (from.data.pays ?? []).filter((d) => d !== debtId).length === 0) fail(`${debt.paid_by} is a refactor slice and pays nothing else; drop that slice or give it other debt first`);
    } else if (debt.status !== 'open') fail(`${debtId} is ${debt.status}; only an open or scheduled debt (one a person approved) can be scheduled`);
    if (debt.settled_by_rule) fail(`${debtId} was written down without asking, and the person has not seen it yet; they decide first: ppc ask ${debtId} --pay-in ${sliceId}`);
    const problem = payProblem(s, debt);
    if (problem) fail(problem);
    if (from) {
      editFrontmatter(root, from.file, (doc) => {
        const left = (from.data.pays ?? []).filter((d) => d !== debtId);
        if (left.length) doc.set('pays', left);
        else doc.delete('pays');
      });
    }
    const paidAlready = s.status === 'done';
    setDebtFields(root, register, debtId, { status: paidAlready ? 'paid' : 'scheduled', paid_by: sliceId });
    editFrontmatter(root, target.file, (doc) => {
      const pays = doc.get('pays');
      if (pays?.items) {
        if (!pays.items.some((item) => String(item.value ?? item) === debtId)) pays.items.push(debtId);
      } else doc.set('pays', [debtId]);
    });
    ensureValid(root);
    return { debt: debtId, slice: sliceId, status: paidAlready ? 'paid' : 'scheduled', ...(from ? { moved_from: from.data.id } : {}) };
  });
}

/** `id` and `seen` are the slice and the commit the person was asked about: any other is refused (docs/parallel-plan.md, PAR-33). */
export function approveRed(root, by, { id, seen } = {}) {
  return transact(root, () => {
    if (!by || !by.trim()) fail('--by <name> is required: a human approves the RED tests');
    const entry = inProgress(loadValid(root));
    const s = entry.data;
    if (!WORK_TYPES.includes(s.type)) fail(`${s.id} is a ${s.type} slice: it has no RED phase to approve`);
    if (s.mode === 'light') fail(`${s.id} follows the light cycle: it has no red tests to approve. Build the tests and the code together, then audit`);
    if (id && s.id !== id) fail(`${id} is not the slice in progress here (${s.id}), so its red tests are not approved here`);
    if (s.phase !== 'red') fail(`${s.id} is in the ${s.phase} phase, not red`);
    if (seen !== undefined && !(/^[0-9a-f]{7,40}$/.test(seen) && headSha(root)?.startsWith(seen))) fail(`${s.id}: something was committed since you were asked about its tests (you saw ${seen}); look at them again: ppc ask ${s.id}`);
    requireCommitted(root);

    editFrontmatter(root, entry.file, (doc) => {
      doc.set('red_approved_by', by.trim());
      // The tests the person approved: C06 compares the end of the slice with this commit, not with a commit the agent named red.
      const head = headSha(root);
      if (head) doc.set('red_approved_at', head);
      doc.set('phase', 'green');
    });
    writeActive(root, s.id, 'green');
    ensureValid(root);
    return { slice: s.id, phase: 'green' };
  });
}

/**
 * HUMAN ONLY: the tests of a strict slice have to change (docs/parallel-plan.md, PAR-35). In red they go back to be written again; in green or
 * refactor they are reopened, which takes the approval back, so a person approves them again. No commit and no file of the work is touched.
 */
export function changeTests(root, id, { reason, by } = {}) {
  return transact(root, () => {
    if (!by?.trim()) fail('--by <name> is required: a person says that the tests have to change');
    if (!id) fail('which slice? ppc change-tests <slice> --reason "<what to change>"');
    if (!reason || reason.trim().length < 10) fail('--reason "<what to change>" is required, with at least 10 characters: whoever writes the tests again reads it');
    const model = loadValid(root);
    // closed and not joined yet: another slice that closed at the same time changed the same tests (docs/parallel-plan.md, PAR-37)
    const closed = model.slices.find((x) => x.data.id === id && x.data.status === 'done');
    const problem = closed && reopenProblem(root, closed);
    if (problem) fail(problem);
    if (closed && model.slices.some((x) => x.data.status === 'in_progress')) fail(`another slice is in progress here; finish it before ${id} is reopened`);
    const entry = closed ?? inProgress(model);
    const s = entry.data;
    if (s.id !== id) fail(`${id} is not the slice in progress here (${s.id})`);
    if (!WORK_TYPES.includes(s.type)) fail(`${id} is a ${s.type} slice: it has no approved tests to reopen`);
    if (s.mode === 'light') fail(`${id} follows the light cycle: its tests are not locked, so they change with the code`);
    if (!gitSubjects(root).some((subject) => subject.startsWith(`red(${id})`))) fail(`${id} has no committed tests yet; there is nothing to change`);
    const change = { at: headSha(root), phase: closed ? 'closed' : s.phase, ...(s.red_approved_at ? { approved_at: s.red_approved_at } : {}), reason: reason.trim(), tests_changed_by: by.trim() };
    editFrontmatter(root, entry.file, (doc) => {
      if (closed) for (const field of ['audit', 'closed_on', 'glanced_by', 'glanced_on', 'glance_skipped']) doc.delete(field);
      doc.set('status', 'in_progress');
      doc.set('phase', 'red');
      doc.delete('red_approved_by');
      doc.delete('red_approved_at');
      doc.set('tests_changes', [...(s.tests_changes ?? []), change]);
    });
    // the debt it paid is paid when it closes again (L05)
    for (const register of closed ? model.debt : []) {
      for (const e of register.data.entries) if (e.status === 'paid' && e.paid_by === id) setDebtFields(root, register, e.id, { status: 'scheduled' });
    }
    writeActive(root, id, 'red');
    ensureValid(root);
    return { slice: id, phase: 'red', reason: change.reason };
  });
}

/** Why the tests of a closed slice cannot be reopened, or null: only on its own branch, while the main branch has not got it. */
export function reopenProblem(root, { data: s, file }) {
  if (currentBranch(root) !== sliceBranch(s.id)) return `${s.id} is closed, and this folder is not on its branch, ${sliceBranch(s.id)}`;
  const main = mainBranch(root);
  if (!main) return `${s.id} is closed, and git does not say which is the main branch, so nobody can tell whether it is there`;
  let there = '';
  try {
    there = git(root, ['show', `${main}:./${file}`]);
  } catch {
    // the main branch has not got that file
  }
  return /^status: done$/m.test(there) ? `${s.id} is already in ${main}: what has to change there is a new slice` : null;
}

export function toRefactor(root) {
  return transact(root, () => {
    const entry = inProgress(loadValid(root));
    const s = entry.data;
    if (s.mode === 'light') fail(`${s.id} follows the light cycle: it has no refactor phase. Clean up inside the build, or plan a refactor slice`);
    if (s.phase !== 'green') fail(`${s.id} is in the ${s.phase} phase, not green`);
    requireCommitted(root);
    editFrontmatter(root, entry.file, (doc) => doc.set('phase', 'refactor'));
    writeActive(root, s.id, 'refactor');
    ensureValid(root);
    return { slice: s.id, phase: 'refactor' };
  });
}

/**
 * Under an optional test policy a slice may close without tests, but not silently: a debt entry of kind
 * `test` is proposed, owned by the slice's first component, for a person to decide. Returns its id.
 */
function proposeTestDebt(root, model, slice, today) {
  const component = slice.components[0];
  return appendDebt(root, model, {
    id: nextDebtId(root, model, component),
    component,
    title: `${slice.id} closed without tests`,
    description: `${slice.id} "${slice.title}" changed no test files, so nothing checks its behavior automatically and a later change can break it unnoticed.`,
    kind: 'test',
    origin: { type: 'slice', ref: slice.id },
    created: today,
    proposed_by: 'ai',
    cost_of_delay: { level: 'medium', rationale: 'Grows with every later slice that touches the same behavior.' },
    trigger: `Before a later slice changes the behavior of ${slice.id}.`,
    status: 'proposed',
  });
}

/**
 * Close a slice. The sizes are measured from git here, never taken from the caller, and the result
 * is validated and checked against git before it is kept: if it would be wrong, nothing changes.
 * When the blueprint sets a mutation gate, the score is measured here too (`mutationRunner` replaces
 * Stryker in tests).
 */
/**
 * The account a closing slice gives of the debt it was to pay (`pays`): `debt_paid` lists what it paid, `debt_unpaid` what it did
 * not and why. A feature slice must account for every entry (found in the first real project, F-P2: SL-010 closed without the
 * debt meant for it, and said nothing); a refactor or fix slice, whose work is the debt, pays it unless it says otherwise.
 */
function debtAccount(s, input) {
  const pays = s.pays ?? [];
  const paid = input.debt_paid ?? [];
  const unpaid = input.debt_unpaid ?? [];
  if (!Array.isArray(paid) || paid.some((x) => typeof x !== 'string')) fail('"debt_paid" is a list of debt ids');
  if (!Array.isArray(unpaid) || unpaid.some((u) => typeof u?.id !== 'string')) fail('"debt_unpaid" is a list of { "id": "DEBT-…", "reason": "why it was not paid" }');
  for (const u of unpaid) if (typeof u.reason !== 'string' || u.reason.trim().length < 10) fail(`"debt_unpaid": ${u.id} needs a reason of at least 10 characters`);
  for (const x of [...paid, ...unpaid.map((u) => u.id)]) if (!pays.includes(x)) fail(`${s.id} does not pay ${x} (its "pays" is ${pays.length ? pays.join(', ') : 'empty'})`);
  for (const x of paid) if (unpaid.some((u) => u.id === x)) fail(`${x} is both paid and unpaid; say one`);
  const missing = pays.filter((x) => !paid.includes(x) && !unpaid.some((u) => u.id === x));
  if (s.type === 'feature' && missing.length) {
    fail(`${s.id} pays ${missing.join(', ')}. Say for each whether this slice paid it: "debt_paid": ["${missing[0]}"], or "debt_unpaid": [{ "id": "${missing[0]}", "reason": "why not" }]`);
  }
  return { paid, unpaid: unpaid.map((u) => ({ id: u.id, reason: u.reason.trim() })) };
}

/**
 * The check of the real app that a slice building to screens gives at its close (found in the first real project, F-D12: no
 * test opened the real app for 23 slices, and it failed at start-up). ppc checks the check was given and its screenshots exist,
 * not that the screens look right: the person sees the screenshots.
 */
function uiCheckOf(root, s, input) {
  const screens = s.screens ?? [];
  const check = input.ui_check;
  if (!screens.length || !WORK_TYPES.includes(s.type)) return check;
  if (!check || typeof check !== 'object') {
    fail(`${s.id} builds to ${screens.join(', ')}. Open the real app (\`app.check\` in .architect/ui.md, or how the project starts) and say what you saw: "ui_check": { "command": "<what you ran>", "console_errors": <how many>, "screenshots": [".sddpp/ui-checks/${s.id}/<screen>.png"] }`);
  }
  if (typeof check.command !== 'string' || check.command.trim().length < 3) fail('"ui_check" needs "command": what opened the real app');
  if (!Number.isInteger(check.console_errors) || check.console_errors < 0) fail('"ui_check" needs "console_errors": how many errors the real app printed (0 when none)');
  const shots = check.screenshots ?? [];
  if (!Array.isArray(shots)) fail('"ui_check": "screenshots" is a list of files');
  for (const shot of shots) {
    if (typeof shot !== 'string' || !shot.startsWith(`.sddpp/ui-checks/`) || shot.includes('..')) fail(`"ui_check": a screenshot goes under .sddpp/ui-checks/${s.id}/ (got ${shot})`);
    if (!existsSync(join(root, shot))) fail(`"ui_check": the screenshot ${shot} does not exist`);
  }
  if (!shots.length && !(typeof check.no_screenshots_reason === 'string' && check.no_screenshots_reason.trim().length >= 10)) {
    fail('"ui_check" has no screenshots: take them, or say why there are none in "no_screenshots_reason"');
  }
  return check;
}

/**
 * How the whole suite ran at the close (found in the first real project, SL-032: a failure outside the slice was only a line in
 * the deviations). A failure needs a proposed test debt entry in `debt_created`, so the person decides it like any other debt.
 */
function measurementsOf(model, input) {
  const list = input.measurements;
  if (list === undefined) return undefined;
  const shape = 'a list of { "qa": "QA-001", "command": "<what measured>", "value": "<what it printed>", "met": true|false }';
  if (!Array.isArray(list) || !list.length) fail(`"measurements" is ${shape}`);
  const qas = new Set(model.blueprint.data.quality_attributes.map((q) => q.id));
  return list.map((x) => {
    if (!x || typeof x !== 'object') fail(`"measurements" is ${shape}`);
    if (!qas.has(x.qa)) fail(`"measurements": ${x.qa} is not a quality attribute of the design`);
    if (typeof x.command !== 'string' || x.command.trim().length < 3) fail('"measurements" needs "command": what measured it');
    if (typeof x.value !== 'string' || !x.value.trim()) fail('"measurements" needs "value": what the command printed, as printed');
    if (typeof x.met !== 'boolean') fail('"measurements" needs "met": true or false, your reading of the target (ppc does not judge it)');
    if (x.note !== undefined && (typeof x.note !== 'string' || !x.note.trim())) fail('"measurements": a note is text');
    return { qa: x.qa, command: x.command.trim(), value: x.value.trim(), met: x.met, ...(x.note ? { note: x.note.trim() } : {}) };
  });
}

/**
 * The account of the tools a person chose for the roles this slice called for, from the record the hook keeps, with the agent's reason for a
 * tool it did not use (`tools_unused`). Undefined when no role had a tool adopted. Never a reason to refuse a close: it says what happened.
 */
function toolsOf(root, model, slice, input) {
  const account = toolsAccount(model, slice, readUses(root));
  const given = input.tools_unused;
  if (given !== undefined && !Array.isArray(given)) fail('"tools_unused" is a list: [{ "role": "ui-design", "reason": "<why the tool was not used>" }]');
  const reasons = new Map();
  for (const x of given ?? []) {
    if (!x || typeof x !== 'object' || typeof x.role !== 'string') fail('"tools_unused" needs "role" in each item');
    const its = account.filter((a) => a.role === x.role && (x.tool === undefined || a.tool === x.tool));
    const own = its.find((a) => a.used === false) ?? its[0];
    if (!own || own.used !== false) fail(`"tools_unused": ${x.role} is not a role this slice called for with a tool that was not used (ppc records which were used; ${own ? `${own.tool} ${own.used ? 'was used' : 'has no record'}` : 'it has no tool adopted for this slice'})`);
    if (typeof x.reason !== 'string' || x.reason.trim().length < 5 || /[\r\n]/.test(x.reason)) fail(`"tools_unused": ${x.role} needs "reason", one line of at least 5 characters`);
    for (const a of its.filter((y) => y.used === false)) reasons.set(a, x.reason.trim());
  }
  if (!account.length) return undefined;
  return account.map((a) => (reasons.has(a) ? { ...a, reason: reasons.get(a) } : a));
}

const testDebtIn = (model, input) => {
  const entries = model.debt.flatMap((d) => d.data.entries ?? []);
  return entries.find((e) => e.kind === 'test' && (input.debt_created ?? []).includes(e.id));
};

/** How the suite ran, by the agent's word: only while nobody has recorded the command that runs it. */
function suiteOf(model, input) {
  const suite = input.suite;
  if (suite === undefined) return undefined;
  if (typeof suite?.command !== 'string' || suite.command.trim().length < 3) fail('"suite" needs "command": what ran the whole suite');
  if (!Number.isInteger(suite.failed) || suite.failed < 0) fail('"suite" needs "failed": how many tests failed (0 when none)');
  if (suite.failed > 0 && !testDebtIn(model, input)) {
    fail(`${suite.failed} test${suite.failed === 1 ? '' : 's'} of the suite failed. Propose a debt entry of kind test for them (which tests, why) and list it in "debt_created"; the person decides it, and can tie it to the slice that fixes it`);
  }
  return suite;
}

const DEPENDENCY_FILES = /(^|\/)(package\.json|requirements[\w.-]*\.txt|pyproject\.toml|Pipfile|go\.mod|Cargo\.toml|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|\w+\.csproj|pubspec\.yaml|Package\.swift)$/;
const NODE_DEPENDENCIES = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/** The dependency files a slice changed since it started. Of package.json only what it lists counts: a new script is not a dependency. */
function dependenciesChanged(root, since) {
  const listed = (rev, file) => {
    try {
      const text = git(root, ['show', `${rev}:./${file}`]);
      return file.endsWith('package.json') ? JSON.stringify(NODE_DEPENDENCIES.map((k) => Object.entries(JSON.parse(text)[k] ?? {}).sort())) : text;
    } catch {
      return file.endsWith('package.json') ? JSON.stringify(NODE_DEPENDENCIES.map(() => [])) : ''; // not there on that side
    }
  };
  return git(root, ['diff', '--relative', '--name-only', '-z', '--no-renames', since, 'HEAD']).split('\0')
    .filter((f) => DEPENDENCY_FILES.test(f) && listed(since, f) !== listed('HEAD', f));
}

/** What in the close of a slice nobody was asked about makes its list stop until the person looks. */
/** The debt of this close that a list writes down without asking: small now, and in every commit since the slice started. */
function writeDown(root, model, s, ids) {
  if (!s.approved_under) return [];
  const registers = loadProject(root).debt;
  return ids.filter((id) => {
    const register = registers.find((d) => d.data.entries.some((e) => e.id === id));
    const entry = register?.data.entries.find((e) => e.id === id);
    if (!entry || !writesDown(model, s, entry) || !alwaysSmall(root, register.file, id, s.started_at)) return false;
    setDebtFields(root, register, id, { status: 'open', settled_by_rule: s.approved_under });
    return true;
  });
}
/** The agent writes the cost, so one that was higher, or about security, in some commit is asked whatever it says now. */
function alwaysSmall(root, file, id, since) {
  if (!since) return false;
  return [since, ...git(root, ['log', '--format=%H', `${since}..HEAD`, '--', file]).split('\n').filter(Boolean)].every((rev) => {
    let text;
    try {
      text = git(root, ['show', `${rev}:./${file}`]);
    } catch {
      return true; // the file was not there
    }
    try {
      const entry = parse(text)?.entries?.find((e) => e.id === id);
      return !entry || small(entry);
    } catch {
      return false;
    }
  });
}
function lookFirst(root, s, audit) {
  const files = s.started_at ? dependenciesChanged(root, s.started_at) : [];
  const levels = new Map(loadProject(root).debt.flatMap((d) => d.data.entries).map((e) => [e.id, e.cost_of_delay?.level]));
  const heavy = audit.debt_created.filter((id) => ['medium', 'high'].includes(levels.get(id)));
  return [
    ...(files.length ? [`it changed the dependencies (${files.join(', ')})`] : []),
    ...(audit.suite?.failed ? [`${audit.suite.failed} of the project's tests fail`] : audit.suite?.passed === false ? ['its tests fail'] : []),
    ...(audit.ui_check?.console_errors ? [`the app shows ${audit.ui_check.console_errors} console errors`] : []),
    ...(heavy.length ? [`it left debt that matters (${heavy.join(', ')})`] : []),
  ];
}

/**
 * Run the tests with the command a person recorded, and go by how it ends: { suite, reason, debt }. With failing tests only a person closes
 * the slice, and says why; that same answer approves the debt entry that names them, so it is not asked twice.
 */
function suiteAtClose(root, model, id, input, by, run) {
  const { test: command, problem } = readPace(root);
  if (problem) fail(`the command that runs the tests cannot be read: ${problem}`);
  const reason = input[EXCEPTION];
  if (!command) {
    if (reason !== undefined) fail('--tests-reason closes a slice whose tests ppc ran and saw fail, and nobody has said which command runs them: ppc ask test');
    return { suite: suiteOf(model, input) };
  }
  if (input.suite !== undefined) fail(`remove "suite" from the audit input: ppc runs the tests itself (${command}) and records how they ended`);
  if (reason !== undefined) {
    if (!by?.trim()) fail('closing with failing tests is a person\'s decision: say who, or set git config user.name');
    if (typeof reason !== 'string' || reason.trim().length < 10) fail('--tests-reason needs at least 10 characters');
  }
  const { suite, failure } = run(root, command, placeEnv({ number: folderRecord(root)?.number, slice: id, main: paceFolder(root) }));
  // everything was committed when they started, so what is changed now is theirs
  const changed = dirtyPaths(root);
  if (!failure) return { suite, changed };
  const said = `the tests did not pass: \`${command}\` ended with ${failure.how}. What it printed is in ${failure.log}`;
  if (reason === undefined) fail(`${said}. Fix them. If a failure cannot be fixed in ${id}, propose a debt entry of kind test that names the tests, list it in "debt_created", and put it to the person: ppc ask ${id} --tests-reason "<why>"`);
  const debt = testDebtIn(model, input);
  if (!debt) fail(`${said}. To close with them failing, propose a debt entry of kind test that names the tests, and list it in "debt_created": the person's answer approves it`);
  return { suite, changed, reason: reason.trim(), debt };
}

export function finish(root, id, input, { mutationRunner, suiteRunner = runSuite, by, now = new Date() } = {}) {
  return transact(root, () => {
    const model = loadValid(root);
    const entry = model.slices.find((s) => s.data.id === id) ?? fail(`unknown slice ${id}`);
    const s = entry.data;
    if (s.status !== 'in_progress') fail(`${id} is ${s.status}, not in_progress`);
    if (WORK_TYPES.includes(s.type) && s.phase === 'red') fail(`${id} is still in the red phase: its red tests were not approved`);
    requireCommitted(root);
    // A design change left uncommitted would never reach C08 (docs/enforcement.md, R1).
    const design = dirtyDesign(root);
    if (design.length) fail(`the design has uncommitted changes (${design.slice(0, 8).join(', ')}); a build does not edit .architect/. Undo them, or, if the design is wrong, open a change request (ppc change-request) and let a person decide`);
    for (const field of ['diff_lines', 'production_lines', 'test_lines']) {
      if (field in (input ?? {})) fail(`${field} is computed from git; remove it from the audit input`);
    }

    if ('mutation_score' in (input ?? {})) fail('mutation_score is computed by ppc from the mutation tool; remove it from the audit input');

    let production_lines = 0;
    let documentation_lines = 0;
    let test_lines = 0;
    let toolsRecorded;
    let stepsRecorded = [];
    let noted = [];
    let tests;
    let mutation;
    if (s.type === 'spike') {
      if (typeof input?.outcome !== 'string') fail('a spike needs "outcome": what it learned');
      editFrontmatter(root, entry.file, (doc) => {
        doc.set('status', 'done');
        doc.delete('phase');
        doc.set('outcome', input.outcome);
        doc.set('closed_on', now.toISOString().slice(0, 10));
      });
    } else {
      if (!Array.isArray(input?.commits) || input.commits.length === 0) fail('the audit needs "commits": [{ "sha": "...", "kind": "red|green|refactor|structural|docs" }]');
      for (const c of input.commits) {
        const m = measure(root, String(c.sha), generatedGlobs(model.blueprint.data), testGlobs(model.blueprint.data), claimedGlobs(model.blueprint.data));
        if (!m) fail(`commit ${c.sha} was not found in git history`);
        production_lines += m.production_lines;
        documentation_lines += m.documentation_lines;
        test_lines += m.test_lines;
      }
      const policy = testPolicy(model.blueprint.data, s);
      const withoutTests = WORK_TYPES.includes(s.type) && test_lines === 0;
      if (withoutTests && policy === 'required') {
        fail(`the test policy for ${id} is required, but its commits changed no test files. Add tests, or a person changes the policy (test_policy) for this slice.`);
      }
      const account = debtAccount(s, input);
      const ui_check = uiCheckOf(root, s, input);
      const measurements = measurementsOf(model, input);
      const tools = toolsOf(root, model, s, input);
      toolsRecorded = tools;
      // The tests take the longest and write nothing here, so they go after what is cheap to refuse and before the first change to a record.
      const { suite, changed: byTests = [], reason: suiteReason, debt: suiteDebt } = suiteAtClose(root, model, id, input, by, suiteRunner);
      tests = suite?.passed === undefined
        ? 'ppc did not run them: nobody has said which command does. The person decides once: ppc ask test'
        : `${suite.passed ? 'passed' : 'FAILING, closed by a person\'s exception'} (${suite.command}, ${suite.seconds} s)${byTests.length ? `; they changed files, which do not go in the commit of the close: ${byTests.slice(0, 8).join(', ')}` : ''}`;
      let mutation_score = null;
      const gate = model.blueprint.data.budgets.min_mutation_score;
      if (gate !== undefined && WORK_TYPES.includes(s.type)) {
        const command = mutationCommand(model);
        const held = heldBy(root);
        if (held) fail(held);
        const result = runMutation(root, sliceProductionFiles(root, input.commits, generatedGlobs(model.blueprint.data), testGlobs(model.blueprint.data), { any: Boolean(command) }), mutationRunner, { command });
        // a tool that is there and does not finish holds the gate, as Stryker always did; a language whose tool is not there is said, and does not
        const broken = (result.unknown ?? []).filter((u) => !u.missing || u.tool === 'stryker');
        if (broken.length && !input.mutation_override_reason) fail(`the design asks for a mutation score of ${gate}, and it could not be measured in ${broken.flatMap((u) => u.files).slice(0, 8).join(', ')}:\n${broken.map((u) => u.why).join('\n')}`);
        mutation_score = result.score;
        if (result.unknown) {
          mutation = notKnown(result.unknown);
          input = { ...input, deviations: [...(input.deviations ?? []), mutation.slice(0, 400)] };
        }
        if (mutation_score !== null && mutation_score < gate && !input.mutation_override_reason) {
          const shown = result.survivors.slice(0, 10).map((m) => `  ${m.file}:${m.line} ${m.mutator} -> ${String(m.replacement).slice(0, 50)}`);
          const more = result.survivors.length > shown.length ? [`  ... and ${result.survivors.length - shown.length} more`] : [];
          fail(`mutation score ${mutation_score} is below the gate ${gate}. Mutants the tests did not detect:\n${[...shown, ...more].join('\n')}\nThe tests must detect them (a human decides whether to reopen the tests) or a human records mutation_override_reason.`);
        }
      } else if (gate === undefined) {
        // no gate: a run made before the close is recorded if it was of what closes, and a high-risk slice says when there was none
        const run = runThatStands(root, id);
        mutation_score = run?.score ?? null;
        if (run) mutation = `${run.score === null ? 'nothing to judge in its files' : `score ${run.score}; ${run.missed} fault${run.missed === 1 ? '' : 's'} no test noticed`}${run.unknown ? `. ${run.unknown}` : ''}`;
        else if (s.risk && mutationWanted(model)) mutation = `NOT RUN on what closes, and the person asked for it in high-risk slices (${riskOf(s)}): ppc mutation --slice ${id}, before the close`;
        else if (s.risk) mutation = `not run on what closes, and this slice is high risk (${riskOf(s)}). It does not stop the close: ppc ask ${id} --mutation, before it, offers it`;
      }
      const steps = stepsAccount(model, s, readUses(root));
      stepsRecorded = steps;
      const debt_created = [...(input.debt_created ?? [])];
      if (withoutTests && policy === 'optional') debt_created.push(proposeTestDebt(root, model, s, now.toISOString().slice(0, 10)));
      const audit = {
        commits: input.commits,
        production_lines,
        test_lines,
        tests_added: input.tests_added,
        mutation_score,
        decisions: input.decisions ?? [],
        debt_created,
        deviations: input.deviations ?? [],
        ...(input.budget_override_reason ? { budget_override_reason: input.budget_override_reason } : {}),
        ...(input.mutation_override_reason ? { mutation_override_reason: input.mutation_override_reason } : {}),
        ...(account.paid.length ? { debt_paid: account.paid } : {}),
        ...(account.unpaid.length ? { debt_unpaid: account.unpaid } : {}),
        ...(ui_check ? { ui_check } : {}),
        ...(measurements ? { measurements } : {}),
        ...(tools ? { tools } : {}),
        ...(steps.length ? { steps } : {}),
        ...(suite ? { suite } : {}),
        ...(suiteReason ? { [EXCEPTION]: suiteReason } : {}),
      };
      const first = s.approved_under ? lookFirst(root, s, audit) : [];
      if (first.length) audit.look_first = first;
      editFrontmatter(root, entry.file, (doc) => {
        doc.set('status', 'done');
        doc.delete('phase');
        doc.set('audit', audit);
        doc.set('closed_on', now.toISOString().slice(0, 10));
      });
      if (suiteDebt?.status === 'proposed') {
        setDebtFields(root, model.debt.find((d) => d.data.entries.includes(suiteDebt)), suiteDebt.id, { status: 'open', approved_by: by.trim() });
      }
      noted = writeDown(root, model, s, debt_created);
      // `pays` keeps what the slice was to pay; what it did not pay is open again, tied to no slice (W09 says so)
      for (const { id: debtId } of account.unpaid) {
        const register = model.debt.find((d) => d.data.entries.some((e) => e.id === debtId));
        setDebtFields(root, register, debtId, { status: 'open', paid_by: undefined });
      }
    }
    if (PAYERS.includes(s.type)) {
      // The slice is done, so the debt it was scheduled to pay is paid (rule L05 forbids saying so earlier). What it said it did not
      // pay was open again above.
      const unpaid = new Set((input?.debt_unpaid ?? []).map((u) => u.id));
      for (const id of (s.pays ?? []).filter((d) => !unpaid.has(d))) {
        const register = model.debt.find((d) => d.data.entries.some((e) => e.id === id));
        const entry = register?.data.entries.find((e) => e.id === id);
        if (entry?.status === 'scheduled' && entry.paid_by === s.id) setDebtFields(root, register, id, { status: 'paid' });
      }
    }
    writeActive(root, null, null);
    ensureValid(root);

    const problems = checkGit(loadProject(root), root, { tips: new Map([[id, 'HEAD']]) }).filter((f) => f.severity === 'error');
    if (problems.length) fail(`the audit does not match git history:\n${describe(problems)}`);
    // last, so that nothing outside the transaction's files is written for a close that is refused
    if (s.type !== 'spike' && squashes(model.standards?.data?.standards)) git(root, ['update-ref', keepRef(id), headSha(root)]);
    const join = joinFrom(root, model.standards?.data?.standards, id);
    const merge = join && currentBranch(root) === sliceBranch(id) ? `After that commit, ppc joins it to the main branch, only if all the tests pass with the main branch in it: ${join.command}` : mergeAtFinish(model.standards?.data?.standards, s);
    const delegated = s.approved_under ? situation(loadProject(root)) : null;
    return { slice: id, production_lines, test_lines, ...(tests ? { tests } : {}), ...(mutation ? { mutation } : {}), ...(documentation_lines ? { documentation_lines } : {}), ...(toolsRecorded ? { tools: toolsRecorded } : {}), ...(stepsRecorded.length ? { steps: stepsRecorded } : {}), commit: `${delegated && delegated.state !== 'stopped' ? 'Do not wait for the debt, which is asked when the list stops' : 'Once the proposed debt is decided'}, commit every record left in .sddpp/ together: chore(${id}): close slice`, ...(merge ? { merge } : {}), ...(noted.length ? { noted } : {}), ...(delegated ? { delegated } : {}) };
  });
}

/**
 * Keep the commits a closed slice's audit names under refs/pp/<id>, so that a squash or a rebase of its branch does not lose them.
 * `ppc finish` does it when the git standard is a squash; this is for a slice that was squashed under another one.
 */
export function keepCommits(root, id) {
  const s = loadProject(root).slices.find((x) => x.data.id === id)?.data ?? fail(`unknown slice ${id}`);
  if (!s.audit?.commits?.length) fail(`${id} has no audit, so there are no commits to keep`);
  const found = s.audit.commits.map(({ sha }) => resolve(root, String(sha)) ?? fail(`commit ${sha} of ${id} is not in this clone; run it where the slice was built`));
  const tip = latestOf(root, found) ?? fail(`the commits of ${id} are not on one line of history, so no single ref keeps them all`);
  git(root, ['update-ref', keepRef(id), tip]);
  return { slice: id, ref: keepRef(id), commit: tip, push: `git push origin ${keepRef(id)}` };
}

/** What could not be measured, in a sentence: never left out of a result. */
const notKnown = (unknown) => `How much the tests notice is not known in ${unknown.flatMap((u) => u.files).slice(0, 5).join(', ')}: ${[...new Set(unknown.map((u) => u.why))].join('; ')}`;

/**
 * Mutation-test on demand, without changing the project: either the given files, or the production files of a slice, from its audit's
 * commits once it is closed and from those that carry its id until then. How it went is kept in git's folder for the close.
 */
export function mutate(root, { files, slice } = {}, mutationRunner) {
  const model = loadProject(root);
  const command = mutationCommand(model);
  if (files && slice) fail('give --files or --slice, not both');
  if (!files && !slice) fail('say what to mutate: --files <a,b> or --slice <id>');
  let targets = files;
  if (slice) {
    const entry = model.slices.find((s) => s.data.id === slice) ?? fail(`unknown slice ${slice}`);
    const commits = sliceCommits(root, entry.data).map((sha) => ({ sha }));
    if (!commits.length) fail(`${slice} has no commits yet, so its files are not known; pass --files`);
    const { generated, tests } = globsOf(model);
    targets = sliceProductionFiles(root, commits, generated, tests, { any: Boolean(command) });
  }
  const held = heldBy(root);
  if (held) fail(held);
  const head = dirtyPaths(root).some((p) => !isBookkeeping(p)) ? null : headSha(root);
  const from = Date.now();
  const result = runMutation(root, targets, mutationRunner, { command });
  // nothing at all was measured: that is a failure to look, and not a result
  if (result.unknown?.flatMap((u) => u.files).length === targets.length) fail(`${notKnown(result.unknown)}${result.unknown.some((u) => u.missing) ? '\nTo set it up: ppc mutation --setup' : ''}`);
  const seconds = Math.round((Date.now() - from) / 1000);
  if (slice && targets.length) keepRun(root, { slice, head, seconds, files: targets.length, score: result.score, missed: result.survivors.length, ...(result.unknown ? { unknown: notKnown(result.unknown) } : {}) });
  return { ...result, seconds };
}

export function status(root) {
  const model = loadProject(root);
  const taken = debtIdsTaken(root, model);
  const debt = taken.length ? `\nanother worktree has newer debt entries; the next free debt ids are ${taken.map((x) => `${x.id} (${x.component})`).join(', ')}` : '';
  const open = model.slices.find((s) => s.data.status === 'in_progress');
  if (!open) {
    const ready = model.slices.filter((s) => s.data.status === 'ready').map((s) => s.data.id);
    return { text: `no slice is in progress${ready.length ? `; ready to start: ${ready.join(', ')}` : ''}${debt}` };
  }
  return { text: `${open.data.id} "${open.data.title}" is in progress, phase ${open.data.phase}${debt}` };
}

/**
 * HUMAN ONLY (the guard asks the person): say you looked at what a closed slice built, as a user would meet it, or that you will not
 * (`skip`). It records who and when, in the slice's own file, and changes nothing else. Never a gate: a slice closes without it.
 */
export function glance(root, id, { by, skip = false, today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!by || !by.trim()) fail('--by <name> is required (or set git config user.name): a person says they looked');
  return transact(root, () => {
    const model = loadValid(root);
    const entry = model.slices.find((s) => s.data.id === id) ?? fail(`unknown slice ${id}`);
    if (entry.data.status !== 'done') fail(`${id} is ${entry.data.status}; a glance is at what a closed slice built`);
    if (entry.data.glanced_by) fail(`${id} was already looked at by ${entry.data.glanced_by} on ${entry.data.glanced_on}`);
    editFrontmatter(root, entry.file, (doc) => {
      doc.set('glanced_by', by.trim());
      doc.set('glanced_on', today);
      if (skip) doc.set('glance_skipped', true);
    });
    ensureValid(root);
    return { slice: id, glanced_by: by.trim(), glanced_on: today, skipped: Boolean(skip) };
  });
}

// ── standards: security, observability, git, CI ──────────────────────────────────

const ANSWER_FIELDS = ['decision', 'choice', 'details', 'trigger', 'reason', 'measure_command', 'measure_on', 'allowed_tools', 'code_scanner', 'from_profile', ...PRODUCTION_COMMANDS.map((c) => c.field), 'mutation_command', 'after', 'decided_by', 'decided_on'];
const answerOf = (item) => Object.fromEntries(ANSWER_FIELDS.filter((k) => item[k] !== undefined).map((k) => [k, item[k]]));

/** The answer one call asks for, checked against what the contract allows; a refusal says why. */
function standardAnswer(id, { adopt, details, later, trigger, notNeeded, reason }) {
  const spec = BY_ID.get(id) ?? fail(`unknown standard ${id}; the standards are ${STANDARDS.map((s) => s.id).join(', ')}`);
  const asked = [adopt !== undefined, Boolean(later), Boolean(notNeeded)].filter(Boolean).length;
  if (asked !== 1) fail(`say one answer for ${id}: --adopt <choice>, --later --trigger <what>, or --not-needed --reason <why>`);
  if (adopt !== undefined) {
    if (!validChoice(id, adopt)) fail(`${adopt} is not a choice for ${id}; the choices are ${[...Object.keys(spec.choices), ...(spec.custom === false ? [] : [CUSTOM])].join(', ')}`);
    if (adopt === CUSTOM && !(details?.trim().length >= 5)) fail(`a custom ${id} needs --details "<the rule or tool, in your words>" of at least 5 characters`);
    return { decision: 'adopt', choice: adopt, ...(details?.trim() ? { details: details.trim() } : {}) };
  }
  if (later) {
    if (!Object.hasOwn(TRIGGERS, trigger ?? '')) fail(`--later needs --trigger, one of ${Object.keys(TRIGGERS).join(', ')}: what asks again`);
    if ((trigger === 'high_risk_slice') !== (id === 'mutation')) fail(`${id} cannot wait until ${TRIGGERS[trigger]}`);
    return { decision: 'later', trigger, ...(reason?.trim() ? { reason: reason.trim() } : {}) };
  }
  if (!mayBeNotNeeded(id)) fail(`${id} cannot be not needed: every project uses git and runs its checks somewhere; choose ${Object.keys(spec.choices).join(', ')}, or later`);
  if (!(reason?.trim().length >= 5)) fail(`--not-needed needs a --reason of at least 5 characters: why ${id} does not apply here`);
  return { decision: 'not_needed', reason: reason.trim() };
}

// The experience standard also carries the command that measures and the tools the agent may run (docs/standards.md, "Experience").
const checkedMeasure = (text) => {
  const command = String(text).trim();
  if (/[\r\n]/.test(command)) fail('the command is one line');
  if (command.length < 3 || command.length > 300) fail('the command needs 3 to 300 characters: what measures the quality targets and prints the numbers');
  return command;
};
const checkedTool = (text) => {
  const name = String(text).trim();
  if (!/^[^,\r\n"]{2,80}$/.test(name)) fail(`a tool name needs 2 to 80 characters, with no comma or quote (got "${name}")`);
  return name;
};
/** The command and the tools an adopted experience answer ends up with: what is asked, else what the one before it had. */
function experienceExtras(before, { measure, tools, addTool, measureNone, reason }, today) {
  if (measureNone && measure !== undefined) fail('--measure-none says nothing measures the targets and --measure gives the command that does: not both');
  if (measureNone && !(reason?.trim().length >= 5)) fail('--measure-none needs a --reason of at least 5 characters: why no command measures the quality targets here');
  // deciding that nothing measures replaces a command, and a command decided later replaces that decision
  const measure_command = measureNone ? undefined : measure !== undefined ? checkedMeasure(measure) : before?.measure_command;
  const measure_declined = measureNone ? reason.trim() : measure !== undefined ? undefined : before?.measure_declined;
  let allowed = tools !== undefined ? tools.map(checkedTool) : before?.allowed_tools;
  if (new Set(allowed ?? []).size !== (allowed ?? []).length) fail('a tool is listed twice');
  if (addTool !== undefined) {
    const name = checkedTool(addTool);
    if ((allowed ?? []).includes(name)) fail(`${name} is already on the list of tools`);
    allowed = [...(allowed ?? []), name];
  }
  // the command has its own day: a new one is today, one kept keeps the day it was decided
  const measure_on = measure !== undefined ? today : before?.measure_on ?? before?.decided_on;
  return { ...(measure_command ? { measure_command, measure_on } : {}), ...(measure_declined ? { measure_declined } : {}), ...(allowed?.length ? { allowed_tools: allowed } : {}) };
}

/** The scanner of the code an adopted security answer ends up with: what is asked, else what the one before it had. */
const scannerOf = (before, asked) => {
  const code_scanner = asked ?? before?.code_scanner;
  return code_scanner && code_scanner !== 'none' ? { code_scanner } : {};
};

/** The commands an adopted production answer ends up with: what is asked, else what the one before it had. */
function productionCommands(before, asked, choice) {
  const out = {};
  for (const { flag, field } of PRODUCTION_COMMANDS) {
    if (asked[flag] !== undefined) {
      const problem = productionProblem(asked[flag], flag);
      if (problem) fail(`--${flag}: ${problem}`);
    }
    const command = (asked[flag] === undefined ? undefined : splitCommands(asked[flag]).join(' ;; ')) ?? before?.[field];
    if (command) out[field] = command;
  }
  if (choice === 'platform' && out.deploy_command) fail('with platform there is no --deploy: the platform deploys when the main branch changes. For a command of your own, adopt on-approval');
  if (choice === 'on-approval' && !out.deploy_command) fail('on-approval needs --deploy "<command>": what puts a version in service when you pick it');
  return out;
}

/**
 * HUMAN ONLY (the guard asks the person): decide one standard, or with `acceptRecommended` every undecided one as recommended from
 * the design and the repository. A standard decided again keeps its earlier decision in `history`. Writes `.sddpp/standards.yaml`
 * and nothing else.
 */
export function decideStandard(root, id, { acceptRecommended = false, by, today = new Date().toISOString().slice(0, 10), measure, tools, addTool, measureNone, deploy, verify, rollback, ready, errors, alerts, codeScanner, command, fromProfile, ...answer } = {}) {
  if (!by || !by.trim()) fail('--by <name> is required (or set git config user.name): a person decides the standards');
  if (codeScanner !== undefined && id !== 'security') fail(`only the security standard has a scanner of the code; ${id ?? 'every standard'} has none`);
  if (codeScanner !== undefined && !['semgrep', 'none'].includes(codeScanner)) fail('--code-scanner is semgrep, or none to turn it off');
  if (command !== undefined && id !== 'mutation') fail(`--command goes with mutation; ${id ?? 'every standard'} has none`);
  if (command !== undefined && command !== 'none' && productionProblem(command)) fail(`--command: ${productionProblem(command)}`);
  const commands = { deploy, verify, rollback, ready, errors, alerts };
  const asksCommands = Object.values(commands).some((x) => x !== undefined);
  const extras = { measure, tools, addTool, measureNone, reason: answer.reason };
  const asksExtras = [measure, tools, addTool].some((x) => x !== undefined) || Boolean(measureNone);
  const asksAnswer = answer.adopt !== undefined || Boolean(answer.later) || Boolean(answer.notNeeded);
  if (asksExtras && id !== 'experience') fail(`only the experience standard has a measuring command and tools; ${id ?? 'every standard'} has neither`);
  if (asksCommands && id !== 'production') fail(`only the production standard has commands to deploy, check and go back; ${id ?? 'every standard'} has none`);
  if (asksCommands && asksAnswer && answer.adopt === undefined) fail('--deploy, --verify, --rollback, --ready, --errors and --alerts go only with --adopt, or alone once production is adopted');
  return transact(root, () => {
    const model = loadProject(root);
    if (!model.blueprint) fail('there is no design yet (.architect/blueprint.yaml); the standards are decided after it');
    const file = '.sddpp/standards.yaml';
    const abs = join(root, file);
    let list = [];
    if (existsSync(abs)) {
      const data = parseDocument(readFileSync(abs, 'utf8')).toJSON();
      list = Array.isArray(data?.standards) ? data.standards : fail(`${file} has no list of standards; fix it by hand first`);
    }
    const decided = (one) => list.find((s) => s.id === one && s.decision !== 'pending');
    const answers = {};
    // a change to the command or the tools is not a change of terms: the day the standard was decided stays
    const keepDay = new Set();
    if (acceptRecommended) {
      if (asksExtras) fail('--measure, --tools and --add-tool change one standard: name it, and do not use --accept-recommended');
      if (id) fail('name a standard, or use --accept-recommended, not both');
      const recommended = recommend(model.blueprint.data, model.facts ?? projectFacts(root));
      for (const s of ASKED) {
        if (decided(s.id)) continue;
        const { why, ...plain } = recommended[s.id];
        answers[s.id] = plain;
      }
      if (!Object.keys(answers).length) fail('every standard is decided already; to change one, name it: ppc decide-standard <standard> ...');
    } else {
      if (!id) fail('name the standard to decide (ppc decide-standard <standard> ...), or use --accept-recommended');
      const before = list.find((s) => s.id === id);
      if (asksExtras && !asksAnswer) {
        // a change to what the adopted answer carries: the choice stays, and the earlier answer goes to history
        if (before?.decision !== 'adopt') fail(`${id} is not adopted: adopt a choice first (ppc decide-standard ${id} --adopt <choice>), then its command and its tools`);
        answers[id] = { decision: 'adopt', choice: before.choice, ...(before.details ? { details: before.details } : {}), ...experienceExtras(before, extras, today) };
        keepDay.add(id);
      } else if (codeScanner !== undefined && !asksAnswer) {
        if (before?.decision !== 'adopt') fail('security is not adopted: adopt a choice first (ppc ask security), then its scanner');
        answers[id] = { decision: 'adopt', choice: before.choice, ...(before.details ? { details: before.details } : {}), ...scannerOf(before, codeScanner), ...(before.from_profile ? { from_profile: before.from_profile } : {}) };
        keepDay.add(id);
      } else if (command !== undefined && !asksAnswer) {
        if (before?.decision !== 'adopt') fail('nobody said yes to mutation testing: ppc ask mutation first, then its command');
        answers[id] = { decision: 'adopt', choice: before.choice, ...(command === 'none' ? {} : { mutation_command: command.trim() }) };
        keepDay.add(id);
      } else if (asksCommands && !asksAnswer) {
        if (before?.decision !== 'adopt') fail(`${id} is not adopted: adopt a choice first (ppc ask ${id}), then its commands`);
        answers[id] = { decision: 'adopt', choice: before.choice, ...(before.details ? { details: before.details } : {}), ...productionCommands(before, commands, before.choice) };
      } else if (id === 'production' && answer.adopt !== undefined) {
        // a full answer: a command that is not given again is not carried over
        const one = standardAnswer(id, answer);
        answers[id] = { ...one, ...productionCommands(undefined, commands, one.choice) };
      } else if (id === 'mutation') {
        const one = standardAnswer(id, answer);
        // turned off and on again, the command of the project is still the one a person read
        const kept = command === 'none' ? undefined : command?.trim() ?? before?.mutation_command ?? before?.history?.findLast((h) => h.decision === 'adopt')?.mutation_command;
        const after = lastRisky(model);
        answers[id] = { ...one, ...(one.decision === 'adopt' && kept ? { mutation_command: kept } : {}), ...(one.decision === 'later' && after ? { after } : {}) };
      } else {
        const one = standardAnswer(id, answer);
        answers[id] = one.decision === 'adopt' && id === 'security' ? { ...one, ...scannerOf(before?.decision === 'adopt' ? before : undefined, codeScanner) } : one.decision === 'adopt' && id === 'experience' ? { ...one, ...experienceExtras(before?.decision === 'adopt' ? before : undefined, extras, today) } : one;
      }
    }
    for (const [one, plain] of Object.entries(answers)) {
      const before = list.find((s) => s.id === one);
      // the profile a value came from (docs/settings-plan.md): what it carries may change and it stays the profile's; another choice is the person's
      const profile = fromProfile ?? (keepDay.has(one) ? before.from_profile : undefined);
      if (fromProfile && before?.decision === plain.decision && before.choice === plain.choice) {
        list = list.map((s) => (s === before ? { ...before, from_profile: fromProfile } : s));
        continue;
      }
      const history = [...(before?.history ?? []), ...(before && before.decision !== 'pending' ? [answerOf(before)] : [])];
      const next = { id: one, ...plain, ...(profile ? { from_profile: profile } : {}), decided_by: by.trim(), decided_on: keepDay.has(one) ? before.decided_on : today, ...(history.length ? { history } : {}) };
      list = before ? list.map((s) => (s === before ? next : s)) : [...list, next];
    }
    const order = (s) => STANDARDS.findIndex((x) => x.id === s.id);
    list.sort((a, b) => order(a) - order(b));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, stringify({ standards: list }, { lineWidth: 0 }));
    const problems = validateModel(loadProject(root)).filter((f) => f.file === file && f.severity === 'error');
    if (problems.length) fail(`the decision would leave ${file} invalid:\n${describe(problems)}`);
    const words = Object.entries(answers).map(([one]) => `${one}: ${describeAnswer(list.find((s) => s.id === one))}`);
    return { decided: Object.fromEntries(Object.entries(answers).map(([one]) => [one, describeAnswer(list.find((s) => s.id === one))])), text: `${words.join('\n')}\nRecorded in ${file}. Next: run \`ppc constitution\` so CLAUDE.md lists the adopted standards.${answers.mutation?.decision === 'adopt' ? ' Then install and set up the tool, in a commit of its own: `ppc mutation --setup` says how, and `ppc mutation --check` that it works.' : ''}` };
  });
}

// ── tools: the skill, plugin or MCP server a person chose for a role (docs/tools.md) ─────────────

const TOOL_FIELDS = ['decision', 'tool', 'tools', 'trigger', 'reason', 'decided_by', 'decided_on'];
const toolAnswerOf = (item) => Object.fromEntries(TOOL_FIELDS.filter((k) => item[k] !== undefined).map((k) => [k, item[k]]));

/**
 * Record one role's decision in `.sddpp/tools.yaml`: a tool adopted, the choice deferred until a trigger, or not needed. A person's:
 * the guard lets the command through only when they picked it in the question panel. Nothing is written when the result would be
 * invalid, and an earlier decision of the same role goes to its `history`.
 */
export function decideTool(root, role, { by, today = new Date().toISOString().slice(0, 10), adopt, kind, source, pinned, access, accessReason, check, add = false, remove, later, trigger, notNeeded, reason } = {}) {
  if (!by || !by.trim()) fail('--by <name> is required (or set git config user.name): a person decides which tool a project uses');
  const roles = ROLES.map((r) => r.id);
  if (!role) fail(`name the role to decide (ppc decide-tool <role> ...); the roles are ${roles.join(', ')}`);
  if (!roles.includes(role)) fail(`unknown role ${role}; the roles are ${roles.join(', ')}`);
  const asked = [adopt !== undefined, remove !== undefined, Boolean(later), Boolean(notNeeded)].filter(Boolean).length;
  if (asked !== 1) fail(`say one answer for ${role}: --adopt <tool> --kind <skill|plugin|mcp|cli> (--add keeps the ones it has), --remove <tool>, --later --trigger <what>, or --not-needed --reason <why>`);
  if (add && adopt === undefined) fail('--add goes with --adopt <tool>');
  const has = add || remove !== undefined ? toolsIn(loadProject(root).tools?.data?.tools?.find((e) => e.role === role)) : [];
  let answer;
  if (adopt !== undefined) {
    const tool = toolFromFlags({ adopt, kind, source, pinned, access, accessReason, check }, fail);
    answer = adoptAnswer([...has.filter((t) => !sameTool(t, tool)), tool]);
  } else if (remove !== undefined) {
    const left = has.filter((t) => t.name !== remove);
    if (left.length === has.length) fail(`${role} has no tool named ${remove}${has.length ? `; it has ${has.map((t) => t.name).join(', ')}` : ''}`);
    if (!left.length) fail(`${remove} is the only tool of ${role}: say --not-needed --reason <why>, or --adopt another`);
    answer = adoptAnswer(left);
  } else if (later) {
    if (!Object.hasOwn(TOOL_TRIGGERS, trigger ?? '')) fail(`--later needs --trigger, one of ${Object.keys(TOOL_TRIGGERS).join(', ')}: what asks again`);
    answer = { decision: 'later', trigger };
  } else {
    if (!(reason?.trim().length >= 5)) fail(`--not-needed needs a --reason of at least 5 characters: why ${role} does not apply here`);
    answer = { decision: 'not_needed', reason: reason.trim() };
  }
  return recordToolAnswers(root, [{ role, answer }], { by, today });
}

/** Write the answers of one or several roles in one step: all of them, or none (a file the contract rejects is put back as it was). */
function recordToolAnswers(root, items, { by, today }) {
  const roles = ROLES.map((r) => r.id);
  return transact(root, () => {
    const model = loadProject(root);
    if (!model.blueprint) fail('there is no design yet (.architect/blueprint.yaml); the tools are decided after it');
    const file = '.sddpp/tools.yaml';
    const abs = join(root, file);
    let list = [];
    if (existsSync(abs)) {
      const data = parseDocument(readFileSync(abs, 'utf8')).toJSON();
      list = Array.isArray(data?.tools) ? data.tools : fail(`${file} has no list of tools; fix it by hand first`);
    }
    for (const { role, answer } of items) {
      const before = list.find((e) => e.role === role);
      const history = [...(before?.history ?? []), ...(before && before.decision !== 'pending' ? [toolAnswerOf(before)] : [])];
      const next = { role, ...answer, decided_by: by.trim(), decided_on: today, ...(history.length ? { history } : {}) };
      list = before ? list.map((e) => (e === before ? next : e)) : [...list, next];
    }
    const order = (e) => (roles.includes(e.role) ? roles.indexOf(e.role) : roles.length);
    list.sort((a, b) => order(a) - order(b));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, stringify({ tools: list }, { lineWidth: 0 }));
    const problems = validateModel(loadProject(root)).filter((f) => f.file === file && f.severity === 'error');
    if (problems.length) fail(`the decision would leave ${file} invalid:\n${describe(problems)}`);
    const lines = items.map(({ role, answer }) => `${role}: ${decisionWords(answer)}`);
    return { role: items[0].role, decision: items[0].answer.decision, decided: Object.fromEntries(items.map(({ role, answer }) => [role, answer.decision])), text: `${lines.join('\n')}\nRecorded in ${file}. Next: run \`ppc constitution\` so the project rules in CLAUDE.md name ${items.length === 1 ? 'it' : 'them'}.` };
  });
}

/**
 * Decide several roles at once, the way the panel offers them (`ppc ask tools`): every role named is not needed (`roles` + `notNeeded` +
 * `reason`), or each role named gets the tool the agent proposed (`use`: "role=kind:name[:read-only],..."). All or nothing. A server that
 * may change things is never decided here: it needs its reason, so it is decided on its own.
 */
export function decideTools(root, { by, today = new Date().toISOString().slice(0, 10), roles, notNeeded, reason, use } = {}) {
  if (!by || !by.trim()) fail('--by <name> is required (or set git config user.name): a person decides which tool a project uses');
  const known = ROLES.map((r) => r.id);
  if ((use !== undefined) === Boolean(roles !== undefined || notNeeded)) fail('say one answer for several roles: either --use "<role>=<kind>:<name>,..." or --roles <a,b,...> --not-needed --reason <why>');
  if (use !== undefined) {
    const given = new Map();
    for (const { role, tool } of parseUse(use, fail)) given.set(role, [...(given.get(role) ?? []), tool]);
    return recordToolAnswers(root, [...given].map(([role, tools]) => ({ role, answer: adoptAnswer(tools) })), { by, today });
  }
  if (!roles?.length) fail(`--roles needs at least one role; the roles are ${known.join(', ')}`);
  for (const [i, role] of roles.entries()) {
    if (!known.includes(role)) fail(`unknown role ${role}; the roles are ${known.join(', ')}`);
    if (roles.indexOf(role) !== i) fail(`${role} is named twice`);
  }
  if (!notNeeded) fail('--roles goes with --not-needed --reason <why>; to adopt a tool for each role, use --use');
  if (!(reason?.trim().length >= 5)) fail('--not-needed needs a --reason of at least 5 characters: why these roles do not apply here');
  return recordToolAnswers(root, roles.map((role) => ({ role, answer: { decision: 'not_needed', reason: reason.trim() } })), { by, today });
}

/**
 * The tools of several roles at once, as the settings panel sends them: `{ role: [{ kind, name, access, access_reason }] }`, each list whole, and an
 * empty one for a role that needs none. What was recorded of a tool that stays (its source, its version, its check) stays with it.
 */
export function setTools(root, chosen, { by, today = new Date().toISOString().slice(0, 10), none }) {
  if (!by || !by.trim()) fail('--by <name> is required (or set git config user.name): a person decides which tool a project uses');
  const list = loadProject(root).tools?.data?.tools ?? [];
  const items = Object.entries(chosen).map(([role, tools]) => {
    const before = toolsIn(list.find((e) => e.role === role));
    return { role, answer: tools.length ? adoptAnswer(tools.map((t) => ({ ...before.find((x) => sameTool(x, t)), ...t }))) : { decision: 'not_needed', reason: none } };
  });
  return recordToolAnswers(root, items, { by, today });
}

/**
 * `ppc pace <pace> [--install|--no-install] [--prepare|--no-prepare] [--test]`: how much of the parallel work pp-suite does, and what a new folder needs.
 * A person's choice, written in the repository's main folder. `install` and `prepare` are a command, or false for none needed; `test` is always a command.
 */
export function setPace(root, words, { by, install, prepare, test, chats, cost, sessions, today = new Date().toISOString().slice(0, 10) } = {}) {
  const [pace] = words;
  const given = Object.entries({ install, prepare, test }).filter(([, v]) => v !== undefined);
  if (words.length > 1 || (words.length ? !Object.hasOwn(PACES, pace) : !given.length && [chats, cost, sessions].every((v) => v === undefined))) fail(`say one pace: ${Object.keys(PACES).join(', ')}`);
  if (!by?.trim()) fail('--by <name> is required (or set git config user.name): a person decides the pace');
  for (const [name, command] of given) {
    const problem = command === false && name !== 'test' ? null : commandProblem(command);
    if (problem) fail(`--${name}: ${problem}`);
  }
  for (const [name, value, most] of [['chats', chats, 3], ['cost', cost, 500], ['sessions', sessions, 50]]) {
    if (value === undefined) continue;
    const n = Number(value);
    if (!(n > 0 && n <= most) || (name !== 'cost' && !Number.isInteger(n))) fail(`--${name}: a ${name === 'cost' ? 'figure in USD above 0' : 'whole number from 1'}, up to ${most}`);
    given.push([name, n]);
  }
  const main = paceFolder(root);
  if (main !== root) fail(`the pace is the project's, so it is changed in its main folder: ${main}`);
  const { problem, chosen, ...now } = readPace(root);
  if (problem) fail(`fix this file by hand first: ${problem}`);
  const next = { ...now, ...(pace ? { pace } : {}), ...Object.fromEntries(given), decided_by: by.trim(), decided_on: today };
  if (['pace', 'install', 'prepare', 'test', 'chats', 'cost', 'sessions'].every((k) => next[k] === now[k])) return { text: `The pace is already ${next.pace}${given.length ? ', with that setting' : ''}; nothing was written.` };
  if (!existsSync(join(root, '.architect/blueprint.yaml'))) fail('there is no design yet (.architect/blueprint.yaml); the pace is decided after it');
  mkdirSync(join(root, '.sddpp'), { recursive: true });
  writeFileSync(join(root, PACE_FILE), stringify(next, { lineWidth: 0 }));
  return { text: `${renderPace(next)}Recorded in ${PACE_FILE}, which goes in git with the next commit of the project's records.` };
}
