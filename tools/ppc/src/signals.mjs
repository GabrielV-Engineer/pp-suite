// What a monitoring tool says, turned into one list (docs/incidents.md): an error of Sentry and an alert of Grafana become the same kind of
// entry. What each tool prints is recognized by its shape (sources/); any other source gives the list itself. Reading here, and not by a
// model, is what keeps an entry from being lost or changed on the way.
//
// `blind` is what the source could not see or did not give. A cut list and a rule with no data must never read as "nothing fails".

import { LINE, STATES, bad, isObject, link, oneLine, signal } from './sources/common.mjs';
import { SOURCES } from './sources/index.mjs';

const MAX = 500;
const KINDS = ['error', 'alert'];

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

/** The signals of one source and what it could not see. `command`: what printed the text, to tell when its options hide something. */
export function readSignals(text, { command = '', now = Date.now() } = {}) {
  if (!text.trim()) {
    const nothing = SOURCES.map((s) => s.empty?.(command)).find(Boolean);
    if (nothing) return nothing;
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    bad('it is not JSON');
  }
  if (data === null || typeof data !== 'object') bad('it is not a list');
  const source = SOURCES.find((s) => s.reads(data, command));
  const { list, blind } = source ? source.signals(data, { command, now }) : Array.isArray(data) ? fromList(data) : Array.isArray(data.signals) ? fromList(data.signals, data) : bad('it is not a list');
  blind.unshift(...SOURCES.flatMap((s) => s.warns?.(command, data) ?? []));
  if (list.length > MAX) bad(`it has ${list.length} entries, more than ${MAX}: group the ones that are the same`);
  if (new Set(list.map((e) => e.ref)).size !== list.length) bad('a "ref" is repeated');
  return { list, blind };
}
