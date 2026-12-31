// Cloudflare: the errors of its Workers (Workers Issues), with a plain GET to its REST API. Its schema does not say if its dates are in
// seconds or in milliseconds, so both are read.
import { bad, code, instant, isObject, oneLine, signal } from './common.mjs';

const LIST = /\/workers\/observability\/issues\b/;
const STATE = { active: 'ongoing', resolved: 'resolved', ignored: 'archived' };
const isIssue = (x) => isObject(x) && 'service' in x && 'firstObserved' in x;

export default {
  name: 'Cloudflare',
  reads: (data, command) => isObject(data) && data.success === true && Array.isArray(data.result) && (data.result.length ? data.result.every(isIssue) : LIST.test(command)),
  signals({ result, result_info: info }) {
    const list = result.map((x, i) => {
      if (!/^[\w-]{1,100}$/.test(x.id ?? '') || !oneLine(x.service) || !Number.isInteger(x.count) || x.count < 1) bad(`issue ${i + 1} of Cloudflare has no id, no service or no count`);
      return signal({ ref: `cloudflare:${oneLine(x.service)}/${/[0-9a-f]{24}|\d{9}/i.test(x.id) ? code(x.id) : x.id}`, source: 'Cloudflare', source_state: STATE[x.status] ?? null, title: oneLine(x.title), times: x.count, first_seen: instant(x.firstObserved), last_seen: instant(x.lastObserved) });
    });
    return { list, blind: info?.total_count > result.length ? [`Cloudflare has ${info.total_count} issues and gave ${result.length}: set perPage=100 in the address, or ask for one service`] : [] };
  },
};
