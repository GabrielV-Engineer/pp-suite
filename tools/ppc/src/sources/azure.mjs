// Azure Monitor: the alerts of a subscription, with `az rest --url '/subscriptions/{subscriptionId}/providers/Microsoft.AlertsManagement/alerts?…'`.
import { bad, day, isObject, oneLine, signal, together } from './common.mjs';

const LIST = /Microsoft\.AlertsManagement\/alerts\?/i;
const essentials = (x) => (isObject(x) && isObject(x.properties?.essentials) ? x.properties.essentials : null);

/** The group and the name of its rule, never the number of the subscription. A rule can come as an id, as a name, or as an address. */
function ruleOf(alert, e) {
  const rule = oneLine(e.alertRule, 500) ?? '';
  const id = /^\/subscriptions\/[^/]+\/resourcegroups\/([^/]+)\/.*\/([^/]+)$/i.exec(rule);
  const group = id?.[1] ?? oneLine(e.targetResourceGroup);
  const name = id?.[2] ?? (rule && !rule.includes('/') ? rule : oneLine(alert.name));
  if (!name) bad('an alert of Azure has no name and no rule');
  return `azure:${group ? `${group}/` : ''}${name}`;
}
const stateOf = (e) => (e.actionStatus?.isSuppressed ? 'silenced' : { Acknowledged: 'acknowledged', Closed: 'resolved' }[e.alertState] ?? 'firing');

export default {
  name: 'Azure',
  reads: (data, command) => isObject(data) && Array.isArray(data.value) && (data.value.length ? data.value.every(essentials) : LIST.test(command)),
  signals(data, { now }) {
    const list = together(data.value.map((x) => [x, essentials(x)]).filter(([, e]) => e.monitorCondition !== 'Resolved').map(([x, e]) => {
      const ref = oneLine(ruleOf(x, e), 300);
      // an event, and not a state: it reads as firing until Azure deletes it, thirty days later
      const event = /^ActivityLog/.test(e.monitorService ?? '');
      return signal({ ref, kind: 'alert', source: 'Azure', source_state: stateOf(e), title: oneLine(x.name) ?? ref, severity: [oneLine(e.severity, 40), event && 'an event that Azure never closes'].filter(Boolean).join(', ') || null, first_seen: day(e.startDateTime), last_seen: new Date(now).toISOString() });
    }));
    return { list, blind: data.nextLink ? ['Azure has more alerts than it gave: set pageCount=250 in the address, or ask for one resource group'] : [] };
  },
  warns(command) {
    if (!LIST.test(command)) return [];
    const range = /[?&]timeRange=(\w+)/i.exec(command)?.[1];
    return [
      ...(range === '30d' || /customTimeRange=/i.test(command) ? [] : [`the command looks at the alerts of ${range ? `the last ${range}` : 'the last day'} only, so one that began before does not show: set timeRange=30d in the address`]),
      ...(/[?&]alertState=/i.test(command) ? ['the command asks Azure for one state only, so an alert in another does not show: take alertState out of the address'] : []),
    ];
  },
};
