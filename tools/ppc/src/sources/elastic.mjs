// Elastic: the rules of Kibana, with a plain GET to `/api/alerting/rules/_find?per_page=100`.
import { bad, isObject, oneLine, signal } from './common.mjs';

export default {
  name: 'Elastic',
  reads: (data) => isObject(data) && Array.isArray(data.data) && 'per_page' in data && 'total' in data,
  signals({ data: rules, total }, { now }) {
    const blind = [];
    const list = [];
    if (total > rules.length) blind.push(`Elastic has ${oneLine(total, 20)} rules and gave ${rules.length}: raise per_page in the address, or filter them`);
    for (const r of rules) {
      const name = oneLine(r?.name);
      const status = r?.execution_status?.status;
      if (!name || !r.id || !status) bad('a rule of Elastic has no name, no id or no status; ask for the whole rule, without fields');
      const say = (why) => blind.push(`the rule "${name}" of Elastic ${why}`);
      if (!r.enabled) {
        say('is disabled, so nobody is watching it');
        continue;
      }
      if (status === 'error' || r.last_run?.outcome === 'failed') say('could not be evaluated: whether what it watches is right is not known');
      else if (['pending', 'unknown'].includes(status)) say('has not been evaluated yet');
      const active = r.last_run?.alerts_count?.active ?? 0;
      if (status !== 'active' && !(active > 0)) continue;
      if (status === 'error') continue; // told above, and its count is of an earlier run
      const muted = r.mute_all || Boolean(r.is_snoozed_until) || (Array.isArray(r.active_snoozes) && r.active_snoozes.length > 0);
      list.push(signal({ ref: `elastic:${oneLine(r.id, 100)}`, kind: 'alert', source: 'Elastic', source_state: muted ? 'silenced' : 'firing', title: name, series: active || null, last_seen: new Date(now).toISOString() }));
    }
    if (!rules.length && !total) blind.push('Elastic has no rule that this account can see, so nobody is watching');
    return { list, blind };
  },
};
