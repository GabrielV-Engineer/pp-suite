// Datadog, with its command line: `pup error-tracking issues search` and `pup monitors list`.
import { bad, day, isObject, oneLine, optionOf, plainTool, signal } from './common.mjs';

const isSearch = (x) => isObject(x) && x.type === 'error_tracking_search_result';
const isMonitor = (x) => isObject(x) && 'overall_state' in x && 'query' in x;
const SEARCH = /\bpup\b[^|;&]*\berror-tracking issues search\b/;
const MONITORS = /\bpup\b[^|;&]*\bmonitors list\b/;
const ID = /^[A-Za-z0-9][\w-]{0,80}$/;
/** What it cuts at when the command does not say: neither its output nor its `truncated` tells it. */
const DEFAULTS = { search: 10, monitors: 200 };
const SEARCH_MOST = 100;
const STATE = { OPEN: null, ACKNOWLEDGED: 'acknowledged', RESOLVED: 'resolved', IGNORED: 'archived', EXCLUDED: 'archived' };

/** Muted as a whole: silencing one host or one group leaves the others warning. */
const muted = (m) => Object.hasOwn(m.options?.silenced ?? {}, '*') || (Array.isArray(m.matching_downtimes) && m.matching_downtimes.length > 0);

function fromMonitors(monitors, now) {
  const blind = [];
  const list = [];
  for (const m of monitors) {
    const name = oneLine(m.name);
    if (!name || !Number.isInteger(m.id)) bad('a monitor of Datadog has no name or no id');
    const say = (why) => blind.push(`the monitor "${name}" of Datadog ${why}`);
    if (m.overall_state === 'No Data') say('has no data: whether what it watches is right is not known, and it may be down');
    else if (!['Alert', 'Warn', 'OK'].includes(m.overall_state)) say('has not been evaluated, so whether what it watches is right is not known');
    if (!['Alert', 'Warn'].includes(m.overall_state)) continue;
    // its id in groups of three: the register refuses a long number, because it could be somebody's
    const id = String(m.id).replace(/\B(?=(\d{3})+$)/g, '.');
    list.push(signal({ ref: `datadog:monitor/${id}`, kind: 'alert', source: 'Datadog', source_state: muted(m) ? 'silenced' : 'firing', title: name, severity: m.overall_state === 'Warn' ? 'warning' : Number.isInteger(m.priority) ? `P${m.priority}` : null, first_seen: day(m.overall_state_modified), last_seen: new Date(now).toISOString() }));
  }
  return { list, blind };
}

export default {
  name: 'Datadog',
  reads: (data) => (Array.isArray(data) ? data.length > 0 && data.every(isMonitor) : Array.isArray(data.data) && data.data.length > 0 && (data.data.every(isSearch) || data.data.every(isMonitor))),
  // pup prints nothing at all when it finds nothing, and ends well
  empty: (command) => (/[|;&]/.test(command) ? null : SEARCH.test(command) ? { list: [], blind: [] } : MONITORS.test(command) ? { list: [], blind: ['Datadog found no monitor with that command, so nobody is watching'] } : null),
  signals(data, { now }) {
    const rows = Array.isArray(data) ? data : data.data;
    if (rows.every(isMonitor)) return fromMonitors(rows, now);
    const list = rows.map((x, i) => {
      const times = x.attributes?.total_count;
      if (!ID.test(x.id ?? '') || !Number.isInteger(times) || times < 1) bad(`issue ${i + 1} of Datadog has no id or no total_count`);
      return signal({ ref: `datadog:${x.id}`, source: 'Datadog', times, users: Number.isInteger(x.attributes.impacted_users) ? x.attributes.impacted_users : null });
    });
    return { list, blind: [] };
  },
  warns(command, data) {
    const out = [];
    const rows = Array.isArray(data) ? data : data?.data ?? [];
    const search = SEARCH.test(command);
    if (!search && !MONITORS.test(command)) return out;
    const limit = Number(optionOf(command, 'limit') ?? DEFAULTS[search ? 'search' : 'monitors']);
    const most = search ? Math.min(limit, SEARCH_MOST) : limit;
    if (rows.length >= most) out.push(`Datadog gave ${rows.length}, as many as the command lets it, and does not say whether there are more: ${most < SEARCH_MOST || !search ? 'raise --limit' : 'narrow its --query, or add --state OPEN'}`);
    if (search && !optionOf(command, 'from')) out.push('the command asks Datadog for the errors of the last day only: add --from 7d');
    return out;
  },
  // the search gives an id and how many; what the error is, its state and its versions are asked one by one
  detail: {
    what: 'details',
    asks(command) {
      const plain = plainTool(command, 'pup', /\berror-tracking\s+issues\s+search\b/);
      if (!plain) return null;
      const more = ['org', 'site'].map((o) => [o, optionOf(plain.rest, o)]).filter(([, v]) => /^[\w.-]+$/.test(v ?? '')).map(([o, v]) => ` --${o} ${v}`).join('');
      return (ref) => (/^datadog:[A-Za-z0-9]/.test(ref) && ID.test(ref.slice('datadog:'.length)) ? `${plain.tool} error-tracking issues get ${ref.slice('datadog:'.length)}${more}` : null);
    },
    takes(e, { data }) {
      const a = data.attributes;
      if (!Object.hasOwn(STATE, a.state)) throw new Error('not an issue');
      const { regressed_at: back, regressed_at_version: backIn } = a.regression ?? {};
      e.title = oneLine([a.error_type, a.error_message].filter(Boolean).join(': '));
      e.source_state = a.state === 'OPEN' && back ? 'regressed' : STATE[a.state];
      e.first_seen = day(a.first_seen);
      e.last_seen = day(a.last_seen);
      const seen = [[a.first_seen_version, e.first_seen], [backIn, day(back)], [a.last_seen_version, null]].filter(([v]) => typeof v === 'string' && v);
      e.versions = [...new Set(seen.map(([v]) => v))];
      e.version_seen = Object.fromEntries(seen.filter(([, at]) => at));
      // the first and the last one: it can have been seen in others between them
      if (a.first_seen_version !== a.last_seen_version) e.versions_cut = true;
    },
  },
};
