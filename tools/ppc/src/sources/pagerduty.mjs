// PagerDuty: its incidents, with a plain GET to its REST API. It has no command line of its own in service: the one there was is being archived.
import { createHash } from 'node:crypto';
import { bad, day, earliest, isObject, link, oneLine, signal } from './common.mjs';

/** Each time an alert fires, PagerDuty opens another incident: what stays the same is the service and the title, apart from its numbers. */
const refOf = (x, title) => `pagerduty:${x.service.id}/${createHash('sha256').update(title.replace(/\d+([.,]\d+)*/g, '#').toLowerCase()).digest('hex').slice(0, 8)}`;

export default {
  name: 'PagerDuty',
  reads: (data) => isObject(data) && Array.isArray(data.incidents) && 'more' in data,
  signals(data, { now }) {
    const out = new Map();
    for (const x of data.incidents) {
      if (x?.status === 'resolved') continue;
      const title = oneLine(x?.title ?? x?.summary);
      if (!title || !/^\w+$/.test(x.service?.id ?? '')) bad('an incident of PagerDuty has no title or no service');
      const ref = refOf(x, title);
      const other = out.get(ref);
      // somebody took it only when every one of them is taken
      const state = x.status === 'acknowledged' && (!other || other.source_state === 'acknowledged') ? 'acknowledged' : 'firing';
      out.set(ref, signal({ ref, kind: 'alert', source: 'PagerDuty', title, last_seen: new Date(now).toISOString(), url: link(x.html_url), severity: oneLine(x.priority?.summary ?? (x.urgency ? `${x.urgency} urgency` : null), 40), ...other, source_state: state, series: (other?.series ?? 0) + 1, first_seen: earliest([other?.first_seen, day(x.created_at)]) }));
    }
    return { list: [...out.values()], blind: data.more ? ['PagerDuty has more incidents than it gave: ask for the triggered and acknowledged ones only, with limit=100'] : [] };
  },
  warns: (command) => (/\/incidents\b/.test(command) && /pagerduty/.test(command) && !/date_range=all/.test(command) ? ['PagerDuty gives only the incidents of the last month unless it is told date_range=all: add it to the address'] : []),
};
