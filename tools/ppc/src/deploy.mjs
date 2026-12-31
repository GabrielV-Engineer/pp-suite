// `ppc deploy`, `ppc rollback` and `ppc releases` (docs/standards.md, "Production"): they run the project's own commands, recorded in the
// production standard, and only when a person picks them. pp-suite has no hosting and calls no service.
//
// Each try is an annotated tag, `pp-release/<number>`, on the version it left in service: a file would need a commit, and where a platform
// deploys on every commit of the main branch that commit would start another deploy. The output of the commands is never kept, because it
// may hold secrets.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve as path } from 'node:path';
import { currentBranch, headSha } from './gitcheck.mjs';
import { git, resolve } from './gitmeasure.mjs';
import { LifecycleError } from './lifecycle.mjs';
import { loadProject } from './load.mjs';
import { closedInOrder } from './release.mjs';
import { mainBranch } from './worktrees.mjs';

const fail = (message) => {
  throw new LifecycleError(message);
};
export const short = (sha) => sha.slice(0, 12);
const TAG = 'pp-release/';
const RESULTS = { ok: 'in service', failed: 'failed: the command ended with an error', 'not-answering': 'not in service: the check failed' };

const production = (model) => model.standards?.data?.standards?.find((s) => s.id === 'production');

// ── the record ───────────────────────────────────────────────────

/** Every try on record, oldest first: { tag, number, kind, result, commit (null when nobody knows which), checked, by, at }. */
function readReleases(root) {
  const raw = git(root, ['for-each-ref', `refs/tags/${TAG}*`, '--format=%(refname:strip=2)%00%(*objectname)%00%(contents)%00%00']);
  return raw
    .split('\0\0')
    .map((entry) => entry.replace(/^\n/, '').split('\0'))
    .filter(([tag, commit]) => commit && /^pp-release\/\d+$/.test(tag))
    .map(([tag, commit, text]) => {
      const field = (name) => new RegExp(`^${name}: (.+)$`, 'm').exec(text)?.[1];
      return { tag, number: Number(tag.slice(TAG.length)), kind: field('kind'), result: field('result'), commit: field('version') === 'unknown' ? null : commit, checked: field('checked') === 'yes', by: field('by'), at: field('at') };
    })
    .filter((r) => ['deploy', 'rollback'].includes(r.kind) && Object.hasOwn(RESULTS, r.result))
    .sort((a, b) => a.number - b.number);
}

/** The try that is running, or that was cut before it could be recorded. In git's own folder, shared by the worktrees and never committed. */
const markerPath = (root) => join(path(root, git(root, ['rev-parse', '--git-common-dir']).trim()), 'sddpp/deploying.json');
function readMarker(root) {
  try {
    return JSON.parse(readFileSync(markerPath(root), 'utf8'));
  } catch {
    return null;
  }
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/**
 * What the records say. `current`: the last version that went into service (null when unknown). `previous`: the one before it. `broken`: a
 * later try failed or was cut, so what is in service is not certain. `waiting`: the slices closed after `current` (null without one).
 */
export function releaseState(root, model = loadProject(root)) {
  const releases = readReleases(root);
  let [current, previous, broken] = [null, null, false];
  for (const r of releases) {
    broken = r.result !== 'ok';
    if (broken) continue;
    if (r.kind === 'rollback') [current, previous] = [r.commit ? r : null, null];
    else [current, previous] = [r, current && current.commit !== r.commit ? current : previous];
  }
  const unfinished = readMarker(root);
  const newer = current && new Set(git(root, ['rev-list', 'HEAD', `^${current.commit}`]).split('\n'));
  const waiting = current ? closedInOrder(root, model).filter((c) => newer.has(c.sha)).map((c) => c.slice.id) : null;
  return { releases, current, previous, broken: broken || Boolean(unfinished), unfinished, waiting };
}

/**
 * What is in service and what waits, in a line, or null where no command of the project deploys. `pending`: there is something closed that is
 * not deployed. `broken`: what is in service is not certain.
 */
export function releaseNotice(root, model) {
  const own = production(model);
  if (own?.decision !== 'adopt' || !own.deploy_command || !headSha(root)) return null;
  const { releases, current, broken, unfinished, waiting } = releaseState(root, model);
  // the version that was taken out must not be offered again as if it were news
  const back = releases.at(-1)?.kind === 'rollback' ? ', after going back; the version taken out needs its fix first' : '';
  const now = current ? `in service: ${short(current.commit)}${back}` : `no release on record${back}`;
  if (broken) return { broken, pending: true, waiting: waiting ?? [], text: `${unfinished ? `a ${unfinished.kind} started and did not end` : 'the last try did not end well'}, so what is in service is not certain` };
  const pending = current ? waiting.length > 0 : model.slices.some((s) => s.data.status === 'done');
  return { broken, pending, waiting: waiting ?? [], text: `${now}${waiting?.length ? `; closed and not deployed: ${named(waiting)}` : ''}` };
}

/** What `ppc next` says about it: an uncertain service always; slices that wait, only on the main branch and with nothing in progress. */
export function releaseFact(root, model) {
  const notice = model?.blueprint ? releaseNotice(root, model) : null;
  if (!notice?.pending) return {};
  if (!notice.broken && (model.slices.some((s) => s.data.status === 'in_progress') || currentBranch(root) !== mainBranch(root))) return {};
  return { release: { command: '/pp-release', why: notice.text, waiting: notice.waiting, urgent: notice.broken } };
}

// ── the two commands ─────────────────────────────────────────────

/** What stands in the way of a deploy, or null. The panel asks with the same answer, so a person is not offered what would be refused. */
export function deployProblem(root, model) {
  const own = production(model);
  if (!own || ['pending', 'later'].includes(own.decision)) return 'how this project is deployed is not decided: ppc ask production';
  if (own.decision === 'not_needed') return `this project is not deployed, by decision (${own.reason}). To change it: ppc ask production`;
  if (own.choice === 'platform') return 'the platform deploys when the main branch changes, so there is nothing to run here. To deploy with a command of your own: ppc ask production';
  if (!own.deploy_command) return 'there is no command to deploy: ppc ask production --deploy "<command>"';
  if (!headSha(root)) return 'this is not a git repository with a commit, and a deploy is of a commit';
  const main = mainBranch(root);
  const branch = currentBranch(root);
  if (!main || branch !== main) return `only the main branch is deployed${main ? ` (${main})` : ''}, and ${branch ?? 'no branch'} is checked out`;
  if (git(root, ['status', '--porcelain']).trim()) return 'there are changes that are not in any commit, so the version would not be the one that is recorded. Commit them or put them away first';
  return busy(root);
}

function busy(root) {
  const marker = readMarker(root);
  return marker && alive(marker.pid) ? `another ${marker.kind} is under way (${marker.by}, since ${marker.at})` : null;
}

/** The project's commands learn which version it is and whether it goes in or back: a script that goes back has no other way to know. */
const run = (root, command, quiet, { kind, commit }) => spawnSync('sh', ['-c', command], { cwd: root, stdio: quiet ? 'ignore' : ['ignore', 'inherit', 'inherit'], env: { ...process.env, PP_RELEASE_KIND: kind, PP_RELEASE_VERSION: commit ?? '' } }).status === 0;

function record(root, { kind, result, commit, checked, by, at }) {
  const number = (readReleases(root).at(-1)?.number ?? 0) + 1;
  const tag = `${TAG}${String(number).padStart(3, '0')}`;
  const text = [`${kind} ${commit ? short(commit) : 'to an unknown version'}`, '', `kind: ${kind}`, `result: ${result}`, `version: ${commit ?? 'unknown'}`, `checked: ${checked ? 'yes' : 'no'}`, `by: ${by}`, `at: ${at}`].join('\n');
  git(root, ['tag', '-a', '--no-sign', '-m', text, tag, commit ?? headSha(root)]);
  return tag;
}

/** Runs the command, then the check, and records how it ended. The marker says that it was cut if this process does not get to the end. */
function attempt(root, own, { kind, commit, command, by, quiet }) {
  const at = new Date().toISOString();
  const marker = markerPath(root);
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, `${JSON.stringify({ kind, commit, by, at, pid: process.pid })}\n`);
  const did = run(root, command, quiet, { kind, commit });
  const checked = did && Boolean(own.verify_command);
  const result = !did ? 'failed' : checked && !run(root, own.verify_command, quiet, { kind, commit }) ? 'not-answering' : 'ok';
  let tag;
  try {
    tag = record(root, { kind, result, commit, checked, by, at });
  } catch (error) {
    fail(`${command} ran (${RESULTS[result]}), but git could not record it, so what is in service counts as unknown: ${String(error.stderr ?? error.message).trim()}`);
  }
  rmSync(marker, { force: true });
  return { ok: result === 'ok', result, tag, checked };
}

const notChecked = 'No command checks that it answers, so look at it yourself. To give one: ppc ask production --verify "<command>"';

/** HUMAN ONLY (the guard): puts the commit a person picked in service, with the project's own command. */
export function deploy(root, sha, { by, quiet = false } = {}) {
  if (!by?.trim()) fail('--by <name> is required (or set git config user.name): a person decides each deploy');
  const model = loadProject(root);
  const problem = deployProblem(root, model);
  if (problem) fail(`Nothing was deployed: ${problem}`);
  if (!sha) fail('name the commit to deploy: ppc ask deploy shows what would go into service, with the exact command');
  const commit = headSha(root);
  if (resolve(root, sha) !== commit) fail(`Nothing was deployed: ${sha} is not what is checked out (${short(commit)}). Ask again: ppc ask deploy`);
  const own = production(model);
  if (own.ready_command && !run(root, own.ready_command, quiet, { kind: 'deploy', commit })) fail(`Nothing was deployed: \`${own.ready_command}\` says that this commit is not ready`);
  const done = attempt(root, own, { kind: 'deploy', commit, command: own.deploy_command, by: by.trim(), quiet });
  const text = done.ok
    ? [`${short(commit)} is in service (${done.tag}).`, ...(done.checked ? [] : [notChecked])]
    : [`${short(commit)} is ${RESULTS[done.result]} (${done.tag}).`, own.rollback_command ? 'Go back first and look for the cause after: ppc ask rollback' : 'There is no command to go back: see to the service first, and look for the cause after.'];
  return { ...done, commit, text: text.join('\n') };
}

/** What going back returns to by the records: the last version that answered after a failed try, else the one before it. */
const target = (state) => (state.broken ? state.current : state.previous);

/** HUMAN ONLY (the guard): goes back with the project's own command. It is for an emergency, so the branch and the changes at hand do not stop it. */
export function rollback(root, { by, quiet = false } = {}) {
  if (!by?.trim()) fail('--by <name> is required (or set git config user.name): a person decides it');
  const model = loadProject(root);
  const problem = rollbackProblem(root, model);
  if (problem) fail(`Nothing was done: ${problem}`);
  const own = production(model);
  const commit = target(releaseState(root, model))?.commit ?? null;
  const done = attempt(root, own, { kind: 'rollback', commit, command: own.rollback_command, by: by.trim(), quiet });
  const text = done.ok
    ? [commit ? `Back to ${short(commit)} (${done.tag}).` : `Gone back (${done.tag}). The records do not say to which version: look at what the command printed.`, ...(done.checked ? [] : [notChecked]), 'It does not undo a change to the database.', ...(own.errors_command || own.alerts_command ? ['See whether what was failing stopped: ppc incidents'] : [])]
    : [`Going back ${done.result === 'failed' ? 'failed' : 'ended, but the check failed'} (${done.tag}). See to the service by hand.`];
  return { ...done, commit, text: text.join('\n') };
}

export function rollbackProblem(root, model) {
  const own = production(model);
  if (own?.decision !== 'adopt' || !own.rollback_command) return 'there is no command to go back. To give one: ppc ask production --rollback "<command>"';
  if (!headSha(root)) return 'this is not a git repository with a commit';
  return busy(root);
}

// ── what a person reads ──────────────────────────────────────────

const named = (ids) => `${ids.slice(0, 8).join(', ')}${ids.length > 8 ? ` and ${ids.length - 8} more` : ''}`;

/** The words of the deploy question, or a string that says why there is nothing to ask. */
export function deployQuestion(root, model) {
  const problem = deployProblem(root, model);
  if (problem) return { problem };
  const own = production(model);
  const { current, waiting, broken } = releaseState(root, model);
  const commit = headSha(root);
  const subject = git(root, ['log', '-1', '--format=%s']).trim().slice(0, 100);
  // built under a list the person handed over (docs/autonomy-plan.md), and not looked at yet
  const unlooked = model.slices.map((s) => s.data).filter((s) => s.approved_under && s.status === 'done' && (!s.glanced_by || s.glance_skipped) && (!current || waiting.includes(s.id))).map((s) => s.id);
  const what = !current
    ? 'It is the first one on record.'
    : current.commit === commit
      ? 'That version was already put in service.'
      : `In service: ${short(current.commit)}. ${waiting.length ? `It adds ${named(waiting)}.` : 'No slice was closed since.'}`;
  return {
    commit,
    question: [
      `Deploy ${short(commit)} "${subject}"? ${what}`,
      ...(unlooked.length ? [`Nobody has looked at ${named(unlooked)}, which started without asking you.`] : []),
      ...(broken ? ['The last try did not end well, so what is in service is not certain.'] : []),
      `It runs \`${own.deploy_command}\`.`,
      !own.rollback_command ? 'There is no command to go back.' : current ? 'You can go back after; going back does not undo a change to the database.' : 'No earlier version is on record, so going back may have nothing to go back to.',
    ].join(' '),
  };
}

export function rollbackQuestion(root, model) {
  const problem = rollbackProblem(root, model);
  if (problem) return { problem };
  const to = target(releaseState(root, model));
  return { question: `Go back ${to ? `to ${short(to.commit)} (${to.tag})` : 'to the previous version? The records do not say which one it is'}${to ? '?' : '.'} It runs \`${production(model).rollback_command}\`, and does not undo a change to the database.` };
}

export function renderReleases({ releases, current, previous, broken, unfinished, waiting }) {
  if (!releases.length && !unfinished) return 'There is no release on record. pp-suite knows only of those made with ppc deploy.\n';
  const when = (r) => `${r.at.slice(0, 16).replace('T', ' ')} UTC, ${r.by}`;
  const out = [current ? `In service: ${short(current.commit)} (${current.tag}, ${when(current)})` : 'In service: unknown'];
  if (unfinished) out.push(`A ${unfinished.kind} started and did not end (${when(unfinished)}), so this is not certain.`);
  else if (broken) out.push('The last try did not end well, so this is not certain.');
  if (previous) out.push(`Before it: ${short(previous.commit)} (${previous.tag})`);
  if (waiting) out.push(waiting.length ? `Closed and not deployed: ${named(waiting)}` : 'Every closed slice is deployed.');
  out.push('', 'Every try, newest first:', ...releases.slice(-10).reverse().map((r) => `  ${r.tag}  ${r.kind.padEnd(8)}  ${r.commit ? short(r.commit) : 'unknown     '}  ${RESULTS[r.result]}${r.result === 'ok' && !r.checked ? ' (nobody checked)' : ''}  (${when(r)})`));
  return `${out.join('\n')}\n`;
}
