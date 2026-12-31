import { releaseFact } from './deploy.mjs';
import { incidentsFact } from './incidents.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from './load.mjs';
import { validateModel } from './validate.mjs';
import { designState, nextSteps, noDesignNext, renderNext } from './next.mjs';
import { isTestPath, testGlobs } from './testpaths.mjs';
import { GUARD_SCRIPT, HOOK_NAME, ciWarning } from './install.mjs';
import { sessionMapLine } from './mapflow.mjs';
import { constitutionState } from './constitution.mjs';
import { folderRecord, slicesElsewhere } from './worktrees.mjs';
import { situation, situationOf } from './autonomy.mjs';
import { joinFrom, paceFolder, readPace } from './pace.mjs';
import { propose, worthSaying } from './parallel.mjs';
import { proved } from './mutationsetup.mjs';
import { currentBranch, dirtyPaths } from './gitcheck.mjs';
import { sliceBranch } from './standards.mjs';
import { waitingElsewhere } from './inboxall.mjs';
import { skillsWarning, skillCommands } from './skills.mjs';

// What a session is told when it starts: whose turn it is. A hook runs `ppc session` and Claude Code adds the output to the
// conversation, so an agent starts oriented without anyone typing a command. It is silent outside a pp-suite project, never
// fails, and is capped: it runs at the start of every session.

export const CAP = 2000;

/** The commit subjects of the history, newest first; empty when there is no git repository. */
export function gitSubjects(root) {
  try {
    return execFileSync('git', ['log', '--format=%s'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * What `ppc next` needs from git besides the subjects: the slices that have `build(<id>)` commits and no test file in any of them.
 * Empty outside a git repository.
 */
export function buildFacts(root, testPaths = []) {
  const built = new Set();
  const tested = new Set();
  try {
    const log = execFileSync('git', ['log', '--format=%x01%s', '--relative', '--name-only'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
    for (const commit of log.split('\x01').slice(1)) {
      const [subject, ...files] = commit.split('\n').filter(Boolean);
      const id = /^build\((SL-\d+)\)/.exec(subject)?.[1];
      if (!id) continue;
      built.add(id);
      if (files.some((f) => isTestPath(f, testPaths))) tested.add(id);
    }
  } catch {
    // no repository: nothing to say
  }
  return { buildsWithoutTests: new Set([...built].filter((id) => !tested.has(id))) };
}

/**
 * Files without a commit beside red tests that are committed: `ppc approve` refuses them, so the tests are not finished. A chat that died in the
 * middle leaves this (docs/parallel-plan.md, PAR-36). Read for a launched chat and for the one inbox, not in a chat of the person's.
 */
export function looseRed(root, model) {
  const s = model?.slices.map((x) => x.data).find((x) => x.status === 'in_progress' && x.phase === 'red');
  try {
    const files = s ? dirtyPaths(root) : [];
    return files.length ? { looseRed: { id: s.id, files } } : {};
  } catch {
    return {};
  }
}

/**
 * For a slice in progress whose tests a person sent back or reopened: what they asked, whether there is a red commit since, and whether there is
 * a green one since they approved the tests again. The subjects alone would count the commits from before. Empty for any other slice.
 */
export function changedTestsFacts(root, model) {
  const s = model?.slices.map((x) => x.data).find((x) => x.status === 'in_progress' && x.tests_changes?.length);
  if (!s) return {};
  const since = (from, kind) => {
    try {
      const log = execFileSync('git', ['log', '--format=%s', `${from}..HEAD`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return log.split('\n').some((line) => line.startsWith(`${kind}(${s.id})`));
    } catch {
      return true; // that commit is not in this clone (a rebase): the subjects decide, as for any other slice
    }
  };
  const { at, reason } = s.tests_changes.at(-1);
  return { changedTests: { id: s.id, reason, redone: since(at, 'red'), rebuilt: Boolean(s.red_approved_at) && since(s.red_approved_at, 'green') } };
}

/** The slices that can go side by side, for the main folder and only when the pace is not manual. */
function parallelFact(root, model) {
  if (!model?.blueprint || !existsSync(join(root, '.sddpp/parallel.yaml')) || paceFolder(root) !== root || readPace(root).pace === 'manual') return {};
  const waiting = waitingElsewhere(root);
  const parallel = worthSaying(propose(model));
  // the coordinator's turn: automatic, something left to build, and nothing being built in this folder
  const live = model.slices.map((s) => s.data.status);
  const run = readPace(root).pace === 'automatic' && !process.env.PP_CHAT && !live.includes('in_progress') && live.some((s) => ['ready', 'planned'].includes(s)) ? 'ppc parallel run --json' : undefined;
  return parallel || waiting || run ? { parallel: { ...parallel, ...(waiting ? { waiting } : {}), ...(run ? { run } : {}) } } : {};
}

/** The closed slice whose own folder this is, and how it is joined (docs/parallel-plan.md, PAR-11). */
function joinFact(root, model) {
  if (process.env.PP_CHAT) return {}; // the coordinator that launched this chat joins it: `next` says it is closed
  const branch = currentBranch(root);
  const closed = model?.slices.find((s) => s.data.status === 'done' && branch === sliceBranch(s.data.id))?.data;
  const join = closed && joinFrom(root, model.standards?.data?.standards, closed.id);
  return join ? { join: { slice: closed.id, ...join } } : {};
}

/** The list of slices that start without being asked (docs/autonomy-plan.md): where it stands, and in the folder of a slice, whether that one starts. Nothing without one. */
function delegatedFact(root, model) {
  if (!model?.autonomy) return {};
  const own = paceFolder(root) === root ? undefined : folderRecord(root)?.slice ?? model.slices.find((s) => sliceBranch(s.data.id) === currentBranch(root))?.data.id;
  const now = paceFolder(root) === root ? situation(model) : own ? situationOf(model, own) : null;
  return now ? { delegated: now } : {};
}

/** What `ppc next` needs from the disk besides the model and git's subjects: one place, for the command and the session start. */
export function nextFacts(root, model) {
  const own = paceFolder(root) === root ? undefined : folderRecord(root)?.slice;
  return { ...(own ? { own } : {}), launched: Boolean(process.env.PP_CHAT), ...(process.env.PP_CHAT ? looseRed(root, model) : {}), branch: currentBranch(root), ...buildFacts(root, testGlobs(model?.blueprint?.data)), ...changedTestsFacts(root, model), answers: panelAnswers(root), putOff: putOff(root), elsewhere: slicesElsewhere(root), ...parallelFact(root, model), ...joinFact(root, model), ...releaseFact(root, model), ...incidentsFact(root, model), ...delegatedFact(root, model), mutationProved: Boolean(proved(root)), constitution: constitutionState(root, model) };
}

/** The lines of `.sddpp/answers.jsonl`, parsed; one that cannot be read is left out, and without the file there are none. */
function answerLines(root) {
  let text;
  try {
    text = readFileSync(join(root, '.sddpp/answers.jsonl'), 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  }).filter((x) => x !== null && typeof x === 'object');
}

/** The answers of the question panel that no command has used yet; empty when there is none. */
export function panelAnswers(root) {
  const lines = answerLines(root);
  const used = new Set(lines.map((x) => x.consumed).filter((x) => typeof x === 'string'));
  return lines.filter((x) => typeof x.consumed !== 'string' && typeof x.id === 'string' && typeof x.command === 'string' && typeof x.at === 'number' && !used.has(x.id));
}

/** The debt entries the person was asked about and did not decide ("not yet"), each with when they last said so: `{ 'DEBT-…': seconds }`. */
export function putOff(root) {
  const out = {};
  for (const x of answerLines(root)) {
    if (x.kind !== 'option' || typeof x.at !== 'number' || !Array.isArray(x.declined)) continue;
    const id = x.declined.map((c) => /^ppc approve (DEBT-\S+)/.exec(c)?.[1]).find(Boolean);
    if (id) out[id] = Math.max(out[id] ?? 0, x.at);
  }
  return out;
}

/** The name git would put on a commit here; undefined when none is configured. */
export function gitUserName(root) {
  try {
    return execFileSync('git', ['config', 'user.name'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * A guard that Claude Code is told to run but whose script is gone: the dispatcher fails open, so the test lock and the human-only
 * approvals stop being enforced and nothing says so (issue #8). Empty when no guard is registered (`ppc init` reports that) or the script is there.
 */
export function guardWarning(root) {
  try {
    if (!readFileSync(join(root, '.claude/settings.json'), 'utf8').includes(HOOK_NAME)) return '';
  } catch {
    return '';
  }
  if (existsSync(join(root, GUARD_SCRIPT))) return '';
  return `pp-suite WARNING: the guard is registered but its script is missing (${GUARD_SCRIPT}). Until it is restored the test lock and the human-only approvals are not enforced (the hook fails open). Run \`ppc init --apply --update\`.\n\n`;
}

/** What the project's installed commands lack of what this pp-suite names, as the first lines of a session; empty when there is nothing to say. */
const skillsLine = (root, next) => {
  const warning = skillsWarning(root, skillCommands(next), { all: true });
  return warning ? `${warning}\n\n` : '';
};

export function sessionContext(root, options = {}) {
  const ci = ciWarning(root);
  return guardWarning(root) + (ci ? `${ci}\n\n` : '') + stateContext(root, options);
}

// Claude Code cuts a PreCompact hook's output at 10,000 characters (changelog 2.1.314); these instructions stay well under it.
export const COMPACT_CAP = 2000;

/**
 * What the summary that replaces the conversation at a compaction should keep (Claude Code's PreCompact hook uses this as
 * its instructions). Everything pp-suite records is in files and the session start shows the state again afterwards, so the
 * summary keeps what is only in the conversation and points at the files for the rest. Silent outside a pp-suite project.
 */
export function compactInstructions(root) {
  if (!existsSync(join(root, '.architect/blueprint.yaml'))) return '';
  let open;
  try {
    open = loadProject(root).slices.find((s) => s.data.status === 'in_progress');
  } catch {
    open = undefined;
  }
  const lines = ['This is a pp-suite project. Its design, plan and decisions are in files; after this summary the session start shows the state from `ppc next` again. In the summary:'];
  if (open) {
    const s = open.data;
    lines.push(
      `- Keep that slice ${s.id} "${s.title}" is in progress, in the ${s.phase ?? 'unknown'} phase; its file is ${open.file}.`,
      `- Keep the ids of its acceptance criteria and which of them are met, and its out of scope list: nothing outside it is to be built.`,
      '- Keep what was tried and failed in this slice, and any error not yet fixed.',
    );
  }
  lines.push(
    '- Keep every decision the person made in this conversation that is not yet written in a file, in their words, and any question still open.',
    '- Do not copy the design, the slice files or command output into the summary: name the file instead.',
    '- Approvals and decisions remain the person\'s: never record one as given unless the person gave it.',
  );
  return `${lines.join('\n')}\n`.slice(0, COMPACT_CAP);
}

function stateContext(root, options = {}) {
  if (!existsSync(join(root, '.architect/blueprint.yaml'))) {
    // set up but not designed yet: the first step, not silence; anywhere else the hook stays silent
    if (designState(root) !== 'no-design') return '';
    const first = noDesignNext();
    return `${skillsLine(root, first)}pp-suite: set up, no design yet. State from \`ppc next\`:\n\n${renderNext(first)}`;
  }
  try {
    const model = loadProject(root);
    if (!model.blueprint) return 'pp-suite: this project has a design file that could not be read. `ppc validate` says why.\n';
    const findings = validateModel(model);
    const next = nextSteps(model, gitSubjects(root), findings.filter((f) => f.severity === 'error'), nextFacts(root, model));
    // a session that just began has nothing to clear: the suggestions are for a conversation already under way
    const body = renderNext(next, { suggest: false });
    const text = `pp-suite: ${model.blueprint.data.project.name} (blueprint revision ${model.blueprint.data.revision}). State from \`ppc next\`:\n\n${body}${(() => { const line = sessionMapLine(root, model, options); return line ? `\n${line}` : ''; })()}`;
    return skillsLine(root, next) + (text.length > CAP ? `${text.slice(0, CAP).replace(/\n[^\n]*$/, '')}\n... (shortened; run \`ppc next\` for the rest)\n` : text);
  } catch {
    return 'pp-suite: the state of this project could not be read. Run `ppc validate`.\n';
  }
}
