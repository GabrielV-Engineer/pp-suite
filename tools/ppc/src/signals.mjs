// What a monitoring tool says, turned into one list (docs/incidents.md): an error of Sentry and an alert of Grafana become the same kind of
// entry. The output of their official command lines is recognized by its shape; any other source gives the list itself. Reading here, and not
// by a model, is what keeps an entry from being lost or changed on the way.
//
// `blind` is what the source could not see or did not give. A cut list and a rule with no data must never read as "nothing fails".

import { LifecycleError } from './lifecycle.mjs';

const MAX = 500;
const LINE = /^[^\p{Cc}\u2028\u2029]{1,300}$/u;
const KINDS = ['error', 'alert'];
const STATES = ['new', 'ongoing', 'escalating', 'regressed', 'archived', 'resolved', 'firing'];
const EXPECTED = 'Expected the JSON of `sentry issue list --fresh --json`, the one of `gcx alert rules list --limit 0 -o json`, or a list of { "ref": "<what failed and where, on one line>", "times": 3, "kind": "error" or "alert", "state", "title", "users", "first_seen", "last_seen", "versions": ["<commit>"], "url" }; only ref and, for an error, times are required';
/** Why it cannot be read. What it holds is never repeated: it can carry somebody's data. */
const bad = (why) => {
  throw Object.assign(new LifecycleError(`The errors could not be read: ${why}. ${EXPECTED}`), { why });
};

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const oneLine = (x, max = 200) => (typeof x === 'string' || typeof x === 'number' ? String(x).replace(/[\p{Cc}\u2028\u2029\s]+/gu, ' ').trim().slice(0, max) || null : null);
const link = (x) => (typeof x === 'string' && /^https?:\/\/[^\s]{1,500}$/.test(x) ? x : null);
/** A date, or null when there is none; Go writes a missing one as the year 1. */
const day = (x) => (typeof x !== 'string' || !(Date.parse(x) > 0) ? null : new Date(x).toISOString());
const signal = (fields) => ({ kind: 'error', source: null, source_state: null, title: null, times: null, users: null, series: null, value: null, severity: null, first_seen: null, last_seen: null, versions: [], url: null, runbook: null, ...fields });

// ── Sentry: `sentry issue list --json` ───────────────────────────

function fromSentry(issues, envelope) {
  const blind = [];
  if (envelope.hasMore) blind.push('Sentry has more issues than it gave: raise --limit in the command, or narrow its --query');
  const failed = Array.isArray(envelope.errors) ? envelope.errors.length : 0;
  if (failed) blind.push(`Sentry could not read ${failed} ${failed === 1 ? 'project' : 'projects'}`);
  const list = issues.map((x, i) => {
    const times = Number(x?.count);
    const ref = oneLine(x?.shortId);
    if (!ref || !Number.isInteger(times) || times < 1) bad(`issue ${i + 1} of Sentry has no shortId or no count; with --fields, keep shortId,title,count,userCount,firstSeen,lastSeen,status,substatus,permalink`);
    // the status goes first: Sentry can leave an older substatus beside it
    const state = x.status === 'resolved' ? 'resolved' : x.status === 'ignored' || String(x.substatus).startsWith('archived') ? 'archived' : STATES.includes(x.substatus) ? x.substatus : null;
    return signal({ ref: `sentry:${ref}`, source: 'Sentry', source_state: state, title: oneLine(x.title), times, users: Number.isInteger(x.userCount) ? x.userCount : null, first_seen: day(x.firstSeen), last_seen: day(x.lastSeen), url: link(x.permalink) });
  });
  return { list, blind };
}

// ── Grafana: `gcx alert rules list -o json` ──────────────────────

const GCX_LIMIT = 50;
const noLimit = (command) => /--limit[ =]0(\s|$)/.test(command);
const firing = (a) => /^(firing|alerting|recovering)\b/i.test(a?.state ?? '');
/** It fires because there was nothing to measure, and not for what it measures. Grafana gives such a rule as healthy. */
const noData = (a) => /\((nodata|error)/i.test(a.state) || /^Datasource(NoData|Error)$/.test(a.labels?.alertname ?? '');

/** One rule is one signal, however many series fire: their labels can change from day to day, and each change would look like a new incident. */
function fromGrafana(groups, command, now) {
  const blind = [];
  const list = [];
  if (groups.length === GCX_LIMIT && !noLimit(command)) blind.push(`Grafana gave exactly ${GCX_LIMIT} groups of rules, which is where gcx cuts without saying it: add --limit 0 to the command`);
  for (const group of groups) {
    if (!Array.isArray(group.rules)) bad('a group of Grafana has no rules');
    for (const r of group.rules) {
      if (r?.type === 'recording') continue;
      const name = oneLine(r?.name);
      if (!name) bad('a rule of Grafana has no name');
      const state = String(r.state).toLowerCase();
      const say = (why) => blind.push(`the rule "${name}" of Grafana ${why}`);
      if (r.isPaused) {
        say('is paused, so nobody is watching it');
        continue;
      }
      if (r.health === 'nodata') say('has no data: whether what it watches is right is not known, and it may be down');
      else if (r.health === 'error') say('could not be evaluated: whether what it watches is right is not known');
      else if (!['firing', 'recovering', 'pending', 'inactive', 'normal'].includes(state)) say('is in a state that is not known here');
      if (!['firing', 'recovering'].includes(state)) continue;
      const active = (Array.isArray(r.alerts) ? r.alerts : []).filter(firing);
      const measured = active.filter((a) => !noData(a));
      if (!measured.length && ['nodata', 'error'].includes(r.health)) continue; // told above
      const series = measured.length ? measured : active;
      const since = series.map((a) => day(a.activeAt)).filter(Boolean).sort()[0] ?? null;
      list.push(signal({
        ref: oneLine(r.uid ? `grafana:${r.uid}` : `grafana:${group.file ?? ''}/${group.name ?? ''}/${name}`, 300), kind: 'alert', source: 'Grafana', source_state: 'firing', title: name,
        series: series.length || null, value: active.length && !measured.length ? 'no data' : series.length === 1 ? oneLine(series[0].value, 60) : null, severity: oneLine(r.labels?.severity, 40), first_seen: since, last_seen: new Date(now).toISOString(),
        url: link(r.annotations?.dashboard_url), runbook: link(r.annotations?.runbook_url),
      }));
    }
  }
  return { list, blind };
}

// ── any other source: the list itself ────────────────────────────

function fromList(entries, { total, blind: said = [] } = {}) {
  const list = entries.map((e, i) => {
    const at = `entry ${i + 1}`;
    if (!isObject(e) || typeof e.ref !== 'string' || !LINE.test(e.ref.trim())) bad(`${at} has no "ref" on one line of 300 characters at most`);
    const kind = e.kind ?? 'error';
    if (!KINDS.includes(kind)) bad(`${at} has a "kind" that is not ${KINDS.join(' or ')}`);
    const state = e.state ?? null;
    if (state !== null && !STATES.includes(state)) bad(`${at} has a "state" that is not one of ${STATES.join(', ')}`);
    const whole = (value, field, least) => (value === undefined || value === null ? null : Number.isInteger(value) && value >= least ? value : bad(`${at} has a "${field}" that is not a number from ${least} up`));
    const times = whole(e.times ?? e.count, 'times', 1);
    if (kind === 'error' && times === null) bad(`${at} has no "times" above 0`);
    const date = (field) => (e[field] === undefined || e[field] === null ? null : Number.isNaN(Date.parse(e[field])) ? bad(`${at} has a "${field}" that is not a date`) : new Date(e[field]).toISOString());
    const versions = e.versions ?? e.commits ?? [];
    if (!Array.isArray(versions) || versions.some((v) => typeof v !== 'string')) bad(`${at} has "versions" that are not a list of texts`);
    return signal({ ref: e.ref.trim(), kind, source: oneLine(e.source, 40), source_state: state, title: oneLine(e.title), times, users: whole(e.users, 'users', 0), value: oneLine(e.value, 60), severity: oneLine(e.severity, 40), first_seen: date('first_seen'), last_seen: date('last_seen'), versions, url: link(e.url), runbook: link(e.runbook) });
  });
  const blind = (Array.isArray(said) ? said : [said]).map((x) => oneLine(x)).filter(Boolean);
  if (total !== undefined && total !== list.length) blind.push(`the source had ${oneLine(total, 20)} and the list has ${list.length}`);
  return { list, blind };
}

function recognize(data, command, now) {
  if (Array.isArray(data)) {
    if (data.length && data.every((x) => isObject(x) && 'rules' in x)) return fromGrafana(data, command, now);
    if (data.length && data.every((x) => isObject(x) && 'shortId' in x && !('ref' in x))) return fromSentry(data, {});
    return fromList(data);
  }
  if (isObject(data) && Array.isArray(data.signals)) return fromList(data.signals, data);
  if (isObject(data) && Array.isArray(data.data) && 'hasMore' in data) return fromSentry(data.data, data);
  return bad('it is not a list');
}

/** The signals of one source and what it could not see. `command`: what printed the text, to tell when its options hide something. */
export function readSignals(text, { command = '', now = Date.now() } = {}) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    bad('it is not JSON');
  }
  const { list, blind } = recognize(data, command, now);
  if (/\bgcx\b.*\balert\b/.test(command) && /--state\b/.test(command)) blind.push('the command asks Grafana for one state only, so a rule with no data does not show: take --state out of it');
  if (/\bsentry\b.*\bissues? list\b/.test(command) && !/\s(--fresh|-f)(\s|$)/.test(command)) blind.push('the command line of Sentry can answer with a list it saved before, without the latest errors: add --fresh to the command');
  if (list.length > MAX) bad(`it has ${list.length} entries, more than ${MAX}: group the ones that are the same`);
  if (new Set(list.map((e) => e.ref)).size !== list.length) bad('a "ref" is repeated');
  return { list, blind };
}
