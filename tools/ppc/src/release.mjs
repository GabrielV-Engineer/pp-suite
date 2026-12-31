import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkGit, headSha } from './gitcheck.mjs';
import { git, isBookkeeping, resolve } from './gitmeasure.mjs';
import { pendingGlances } from './glance.mjs';
import { pendingOutside } from './guide.mjs';
import { releaseNotice } from './deploy.mjs';
import { maturityOverview } from './maturity.mjs';
import { openReviews, pendingReviews } from './review.mjs';
import { ASKED } from './standards.mjs';

// `ppc release-check`: what holds the project up before production, from what is already on record. It reads and never writes, runs no
// test and grades nothing. A check with no data is `unknown`, never `ok`, and what pp-suite cannot see is always listed: a person who
// reads "nothing holds it up" must not take it for a certificate.

/** What a person has to look at, because nothing in the project's files says it. */
export const NOT_CHECKED = ['backups', 'servers and domain', 'secrets and permissions of the environment', 'real load', 'legal duties'];

const NAMED = 5;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const some = (names) => `${names.slice(0, NAMED).join(', ')}${names.length > NAMED ? ` and ${names.length - NAMED} more` : ''}`;
const LIVE_DEBT = new Set(['proposed', 'open', 'scheduled']);

/** The closed slices with an audit, oldest first by git: `closed_on` is a day, and older slices do not have it. */
export function closedInOrder(root, model) {
  const position = new Map(git(root, ['rev-list', '--topo-order', 'HEAD']).trim().split('\n').map((sha, i) => [sha, -i]));
  const placed = [];
  for (const { file, data } of model.slices) {
    if (data.status !== 'done' || !data.audit) continue;
    const own = (data.audit.commits ?? []).map((c) => (position.has(String(c.sha)) ? String(c.sha) : resolve(root, String(c.sha)))).filter((sha) => position.has(sha));
    // squashed: its commits are not in this history, but the commit that brought its record is
    const landed = own.length ? own : [git(root, ['log', '-1', '--format=%H', '--', file]).trim()].filter((sha) => position.has(sha));
    if (!landed.length) continue;
    const last = landed.reduce((a, b) => (position.get(b) > position.get(a) ? b : a));
    placed.push({ slice: data, sha: last, at: position.get(last) });
  }
  return placed.sort((a, b) => a.at - b.at);
}

/** What cannot change how the suite ends: records, prose, and the settings of git, the CI and the agent. A lockfile can. */
const NOT_THE_SUITE = /\.(md|mdx|rst|adoc|txt)$|(^|\/)\.git(ignore|attributes)$|^\.(claude|specify|github)\/|^\.gitlab-ci\.yml$/i;

/** The files that differ between a commit and the project as it is now, committed or not, and that the suite may depend on. */
function changedSince(root, sha) {
  const paths = git(root, ['diff', '--relative', '--name-only', '--no-renames', '-z', sha, '--']).split('\0');
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0');
  return [...paths, ...untracked].filter((p) => p && !isBookkeeping(p) && !NOT_THE_SUITE.test(p));
}

function features(model, warnings) {
  const capabilities = new Map(model.blueprint.data.capabilities.map((c) => [c.id, c]));
  const open = model.slices.map((s) => s.data).filter((s) => !['done', 'dropped'].includes(s.status) && s.type !== 'fix');
  const holds = open.filter((s) => s.status === 'in_progress' || s.type === 'skeleton' || capabilities.get(s.capability)?.priority === 'must');
  const rest = open.filter((s) => !holds.includes(s));
  if (rest.length) warnings.push(`${plural(rest.length, 'slice')} not finished that no must-have capability needs: ${some(rest.map((s) => s.id))}`);
  const must = [...capabilities.values()].filter((c) => c.priority === 'must').length;
  return holds.length
    ? { topic: 'Features', state: 'blocks', text: `${plural(holds.length, 'slice')} not finished, must-have or in progress: ${some(holds.map((s) => s.id))}`, command: '/pp' }
    : { topic: 'Features', state: 'ok', text: must ? `${plural(must, 'must-have capability is', 'must-have capabilities are')} finished` : 'no slice in progress; the design marks no capability as must', command: null };
}

function bugs(model) {
  const open = model.slices.map((s) => s.data).filter((s) => s.type === 'fix' && !['done', 'dropped'].includes(s.status));
  return open.length
    ? { topic: 'Bugs', state: 'blocks', text: `${plural(open.length, 'fix', 'fixes')} not finished: ${some(open.map((s) => s.id))}`, command: '/pp' }
    : { topic: 'Bugs', state: 'ok', text: 'every fix that was planned is finished', command: null };
}

function maturity(root, model, warnings) {
  const pathless = model.blueprint.data.components.filter((c) => !c.paths?.length).map((c) => c.id);
  if (pathless.length) warnings.push(`Not graded, because the design gives them no paths: ${some(pathless)}`);
  const rows = maturityOverview(root, { model }).filter((r) => r.files);
  if (!rows.length) return null;
  const ungraded = rows.filter((r) => !r.reviewed || r.graded < r.files || r.unclassified);
  const below = rows.filter((r) => !ungraded.includes(r) && r.at_needed < r.files);
  if (!ungraded.length && !below.length) return { topic: 'Code maturity', state: 'ok', text: `every file of ${plural(rows.length, 'component')} is at the level the design needs`, command: null };
  const parts = [];
  if (below.length) parts.push(`below the level the design needs: ${some(below.map((r) => `${r.component} (${plural(r.files - r.at_needed, 'file')})`))}`);
  if (ungraded.length) parts.push(`${ungraded.length} of ${plural(rows.length, 'component')} not graded, or only in part: ${some(ungraded.map((r) => r.component))}`);
  const command = ungraded.length ? `/pp-maturity ${ungraded.length > 1 ? 'all' : ungraded[0].component}` : `ppc maturity --component ${below[0].component}`;
  return { topic: 'Code maturity', state: 'blocks', text: parts.join('; '), command };
}

function debt(model, warnings) {
  const live = model.debt.flatMap((d) => d.data.entries).filter((e) => LIVE_DEBT.has(e.status));
  const at = (level) => live.filter((e) => e.cost_of_delay?.level === level);
  const high = at('high');
  const lower = ['medium', 'low'].flatMap((l) => at(l));
  if (lower.length) {
    warnings.push(`Debt with a lower cost of waiting: ${['medium', 'low'].filter((l) => at(l).length).map((l) => `${at(l).length} ${l}`).join(', ')}`);
    // when it falls due is free text ("before the site is online"), so it is shown for the person to judge and never interpreted
    const line = (s) => String(s).replace(/\s+/g, ' ').trim();
    for (const e of lower.slice(0, NAMED)) warnings.push(`${e.id} (${e.cost_of_delay.level}${e.status === 'scheduled' && e.paid_by ? `, ${e.paid_by} pays it` : ''}), due: ${line(e.trigger)}`);
    if (lower.length > NAMED) warnings.push(`and ${lower.length - NAMED} more in .sddpp/debt.yaml`);
  }
  return high.length
    ? { topic: 'Technical debt', state: 'blocks', text: `${plural(high.length, 'entry', 'entries')} with a high cost of waiting: ${some(high.map((e) => (e.status === 'scheduled' && e.paid_by ? `${e.id} (${e.paid_by} pays it)` : e.id)))}`, command: `ppc show ${high[0].id}` }
    : { topic: 'Technical debt', state: 'ok', text: 'nothing with a high cost of waiting is unpaid', command: null };
}

function tests(root, closed) {
  const last = closed.filter((c) => c.slice.audit.suite).at(-1);
  if (!last) return { topic: 'Tests', state: 'unknown', text: 'no close recorded a run of the whole suite: run it yourself', command: null };
  const { suite } = last.slice.audit;
  if (suite.passed === false) return { topic: 'Tests', state: 'blocks', text: `the tests failed when ${last.slice.id} closed, and a person let it close: "${last.slice.audit.suite_override_reason}"`, command: '/pp' };
  if (suite.failed) return { topic: 'Tests', state: 'blocks', text: `${plural(suite.failed, 'test')} failed at the last close that ran the whole suite (${last.slice.id})`, command: '/pp' };
  const changed = changedSince(root, last.sha);
  const passed = `the suite passed when ${last.slice.id} closed${suite.passed ? '' : ' (by the agent\'s word: ppc runs it once you name the command, ppc ask test)'}`;
  return changed.length
    ? { topic: 'Tests', state: 'unknown', text: `${passed}, but ${plural(changed.length, 'file')} it may depend on changed since: run it again`, command: null }
    : { topic: 'Tests', state: 'ok', text: `${passed}, and nothing it depends on changed since`, command: null };
}

function quality(model, closed, warnings) {
  const targets = (model.blueprint.data.quality_attributes ?? []).map((q) => q.id);
  const met = new Map();
  for (const { slice } of closed) {
    const now = new Map();
    for (const m of slice.audit.measurements ?? []) now.set(m.qa, (now.get(m.qa) ?? true) && m.met);
    for (const [qa, ok] of now) met.set(qa, { ok, slice: slice.id });
  }
  const measured = targets.filter((q) => met.has(q));
  const never = targets.filter((q) => !met.has(q));
  if (never.length) warnings.push(`${never.length} of ${plural(targets.length, 'quality target')} never measured: ${some(never)}`);
  if (!measured.length) return null;
  const missed = measured.filter((q) => !met.get(q).ok);
  return missed.length
    ? { topic: 'Quality targets', state: 'blocks', text: `not met the last time they were measured: ${some(missed.map((q) => `${q} (${met.get(q).slice})`))}`, command: '/pp-plan' }
    : { topic: 'Quality targets', state: 'ok', text: `${measured.length} of ${targets.length} measured, and met`, command: null };
}

function waiting(model, warnings) {
  const requests = model.changeRequests.map((c) => c.data).filter((c) => ['open', 'accepted'].includes(c.status));
  if (requests.length) warnings.push(`${plural(requests.length, 'design change')} not settled: ${some(requests.map((c) => c.id))}`);
  const chosen = new Map((model.standards?.data?.standards ?? []).map((s) => [s.id, s.decision]));
  const undecided = ASKED.map((s) => s.id).filter((id) => ['later', 'pending', undefined].includes(chosen.get(id)));
  if (undecided.length) warnings.push(`Standards not decided, or left for later: ${undecided.join(', ')}`);
  const looks = [[pendingGlances(model).length, 'closed slice to look at', 'closed slices to look at'], [pendingReviews(model).length + openReviews(model).length, 'review'], [pendingOutside(model).length, 'outside test']].filter(([n]) => n);
  if (looks.length) warnings.push(`Waiting for a person's eyes: ${looks.map(([n, one, many]) => plural(n, one, many)).join(', ')}`);
}

/** What is in service, only where the project has a command that deploys. */
function production(root, model, warnings) {
  const own = model.standards?.data?.standards?.find((s) => s.id === 'production');
  if (!own || ['pending', 'later'].includes(own.decision)) warnings.push('How a version reaches people is not decided (optional): ppc ask production');
  const notice = releaseNotice(root, model);
  if (!notice) return null;
  return { topic: 'Production', state: notice.broken ? 'blocks' : 'ok', text: notice.text, command: notice.pending || notice.broken ? '/pp-release' : null };
}

/** Whether the project can be checked at all, as a reason why not, or null. */
export function cannotCheck(root, model) {
  if (!model.blueprint) return 'there is no design here (.architect/blueprint.yaml)';
  if (!existsSync(join(root, '.git')) && !headSha(root)) return 'this is not a git repository, and the commits are what the audits are checked against';
  if (!headSha(root)) return 'this git repository has no commits yet';
  return null;
}

/** The facts, with no words for a terminal in them. `findings` are the validator's: with an error among them nothing else can be trusted. */
export function releaseFacts(root, model, findings = []) {
  const project = model.blueprint.data.project.name;
  const errors = (list) => list.filter((f) => f.severity === 'error').length;
  const invalid = errors(findings);
  if (invalid) {
    return { project, holds_up: 1, checks: [{ topic: 'Contract', state: 'blocks', text: `${plural(invalid, 'error')} in the project's files; nothing else was looked at until they are fixed`, command: 'ppc validate' }], warnings: [], not_checked: NOT_CHECKED };
  }
  const warnings = [];
  const closed = closedInOrder(root, model);
  const broken = errors(checkGit(model, root));
  const checks = [
    features(model, warnings),
    bugs(model),
    maturity(root, model, warnings),
    debt(model, warnings),
    tests(root, closed),
    quality(model, closed, warnings),
    broken
      ? { topic: 'Contract', state: 'blocks', text: `${plural(broken, 'audit fact')} that git does not back`, command: 'ppc check-git' }
      : { topic: 'Contract', state: 'ok', text: 'the files are valid and the audits match git', command: null },
  ].filter(Boolean);
  const service = production(root, model, warnings);
  if (service) checks.push(service);
  waiting(model, warnings);
  return { project, holds_up: checks.filter((c) => c.state === 'blocks').length, checks, warnings, not_checked: NOT_CHECKED };
}

const MARK = { ok: '✓', blocks: '✗', unknown: '?' };

export function renderRelease(f) {
  const width = Math.max(...f.checks.map((c) => c.topic.length)) + 2;
  const out = [`${f.project}: ${f.holds_up ? `${plural(f.holds_up, 'thing')} to settle before production` : 'nothing pp-suite checks holds it up'}`, ''];
  for (const c of f.checks) {
    out.push(`${MARK[c.state]} ${c.topic.padEnd(width)}${c.text}`);
    if (c.command) out.push(`  ${' '.repeat(width)}→ ${c.command}`);
  }
  if (f.warnings.length) out.push('', 'Worth a look, does not hold it up:', ...f.warnings.map((w) => `  - ${w}`));
  out.push('', `pp-suite does not check: ${f.not_checked.join(', ')}.`, 'This is a checklist, not a certificate. Deploying is your decision.');
  return `${out.join('\n')}\n`;
}
