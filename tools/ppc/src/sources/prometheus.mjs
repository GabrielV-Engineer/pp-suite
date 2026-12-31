// Prometheus (`/api/v1/rules?type=alert`) and its Alertmanager (`amtool alert query -o json`). Both name an alert by its `alertname`, so what
// one lists as firing and the other as silenced is the same signal.
import { bad, day, earliest, isObject, link, oneLine, signal } from './common.mjs';
import { readRules } from './rules.mjs';

const isGroups = (data) => isObject(data) && data.status === 'success' && Array.isArray(data.data?.groups);
const refOf = (name) => `prometheus:${name}`;

/** Several rules can have one name, with another severity or for another team: one signal. A series that fires counts over one that is silenced. */
function byName(list) {
  const out = new Map();
  for (const e of list) {
    const other = out.get(e.ref);
    if (!other || (other.source_state === 'silenced' && e.source_state === 'firing')) out.set(e.ref, e);
    else if (other.source_state === e.source_state) out.set(e.ref, { ...other, series: other.series + e.series, value: null, first_seen: earliest([other.first_seen, e.first_seen]) });
  }
  return [...out.values()];
}

function fromAlertmanager(alerts, now) {
  return alerts.map((a) => {
    const name = oneLine(a.labels?.alertname);
    if (!name) bad('an alert of Alertmanager has no alertname');
    // suppressed: a person silenced it, or another alert that fires covers it
    return signal({ ref: refOf(name), kind: 'alert', source: 'Prometheus', source_state: a.status.state === 'suppressed' ? 'silenced' : 'firing', title: name, series: 1, severity: oneLine(a.labels.severity, 40), first_seen: day(a.startsAt), last_seen: new Date(now).toISOString(), runbook: link(a.annotations?.runbook_url) });
  });
}

export default {
  name: 'Prometheus',
  reads: (data) => isGroups(data) || (Array.isArray(data) && data.length > 0 && data.every((x) => isObject(x) && 'fingerprint' in x && isObject(x.status))),
  signals(data, { now }) {
    if (!isGroups(data)) return { list: byName(fromAlertmanager(data, now)), blind: [] };
    const { list, blind } = readRules(data.data.groups, { source: 'Prometheus', now, refOf: (r, group, name) => refOf(name) });
    return { list: byName(list), blind: [...(data.data.groupNextToken ? ['Prometheus has more groups of rules than it gave: take group_limit out of the address'] : []), ...blind] };
  },
  warns: (command) => (/\bamtool\b.*\balert\b/.test(command) && !/\s(--silenced|-s)(\s|$)/.test(command) ? ['amtool leaves out the alerts that are silenced, without saying it: add --active --silenced to the command'] : []),
};
