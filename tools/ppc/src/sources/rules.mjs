// Groups of alert rules, as Prometheus defined them and Grafana copied: what `/api/v1/rules` and `gcx alert rules list` give.
import { bad, day, earliest, link, oneLine, signal } from './common.mjs';

const firing = (a) => /^(firing|alerting|recovering)\b/i.test(a?.state ?? '');
/** It fires because there was nothing to measure, and not for what it measures. Grafana gives such a rule as healthy. */
const noData = (a) => /\((nodata|error)/i.test(a.state) || /^Datasource(NoData|Error)$/.test(a.labels?.alertname ?? '');

/** `5.454545454545454e-02` is 0.0545 for a person. What is not a plain number stays as it came. */
const readable = (x) => {
  const n = Number(x);
  if (!x || !Number.isFinite(n)) return x;
  return String(Math.abs(n) >= 1000 ? Math.round(n) : Number(n.toPrecision(3)));
};

/** One rule is one signal, however many series fire: their labels can change from day to day, and each change would look like a new incident. */
export function readRules(groups, { source, refOf, now, filtered = false }) {
  const blind = [];
  const list = [];
  let rules = 0;
  for (const group of groups) {
    if (!Array.isArray(group?.rules)) bad(`a group of ${source} has no rules`);
    for (const r of group.rules) {
      if (r?.type === 'recording') continue;
      const name = oneLine(r?.name);
      if (!name) bad(`a rule of ${source} has no name`);
      rules += 1;
      const state = String(r.state).toLowerCase();
      const say = (why) => blind.push(`the rule "${name}" of ${source} ${why}`);
      if (r.isPaused) {
        say('is paused, so nobody is watching it');
        continue;
      }
      if (r.health === 'nodata') say('has no data: whether what it watches is right is not known, and it may be down');
      else if (['error', 'err'].includes(r.health)) say('could not be evaluated: whether what it watches is right is not known');
      else if (r.health === 'unknown') say('has not been evaluated yet');
      else if (!['firing', 'recovering', 'pending', 'inactive', 'normal'].includes(state)) say('is in a state that is not known here');
      if (!['firing', 'recovering'].includes(state)) continue;
      const active = (Array.isArray(r.alerts) ? r.alerts : []).filter(firing);
      const measured = active.filter((a) => !noData(a));
      if (!measured.length && ['nodata', 'error', 'err'].includes(r.health)) continue; // told above
      const series = measured.length ? measured : active;
      const value = active.length && !measured.length ? 'no data' : series.length === 1 ? readable(oneLine(series[0].value, 60)) : null;
      list.push(signal({
        ref: oneLine(refOf(r, group, name), 300), kind: 'alert', source, source_state: 'firing', title: name, series: series.length || null, value, severity: oneLine(r.labels?.severity, 40),
        first_seen: earliest(series.map((a) => day(a.activeAt))), last_seen: new Date(now).toISOString(), url: link(r.annotations?.dashboard_url), runbook: link(r.annotations?.runbook_url),
      }));
    }
  }
  if (!rules && !filtered) blind.push(`${source} has no alert rule${source === 'Grafana' ? ' that this account can see' : ''}, so nobody is watching`);
  return { list, blind };
}
