// Sentry: `sentry issue list --fresh --json`.
import { STATES, bad, day, isObject, link, oneLine, plainTool, signal } from './common.mjs';

const ID = /^[A-Za-z0-9][\w-]*$/;

export default {
  name: 'Sentry',
  reads: (data) => (Array.isArray(data) ? data.length > 0 && data.every((x) => isObject(x) && 'shortId' in x && !('ref' in x)) : Array.isArray(data.data) && 'hasMore' in data),
  signals(data) {
    const [issues, envelope] = Array.isArray(data) ? [data, {}] : [data.data, data];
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
  },
  warns: (command) => (/\bsentry\b.*\bissues? list\b/.test(command) && !/\s(--fresh|-f)(\s|$)/.test(command) ? ['the command line of Sentry can answer with a list it saved before, without the latest errors: add --fresh to the command'] : []),
  // the list does not say in which versions an issue was seen; `issue tags <issue> release` does
  detail: {
    what: 'versions',
    asks(command) {
      const plain = plainTool(command, 'sentry', /\bissues?\s+list\b/);
      if (!plain) return null;
      const org = plain.rest.split(/\s+/).map((w) => /^([a-z0-9][a-z0-9-]*)\/[\w-]*$/.exec(w)?.[1]).find(Boolean);
      return (ref) => {
        const id = ref.slice('sentry:'.length);
        return ID.test(id) ? `${plain.tool} issue tags ${org ? `${org}/` : ''}${id} release --fresh --json` : null;
      };
    },
    takes(e, { topValues, uniqueValues }) {
      e.versions = topValues.map((v) => v.value).filter((v) => typeof v === 'string' && v);
      e.version_seen = Object.fromEntries(topValues.filter((v) => typeof v.value === 'string' && day(v.firstSeen)).map((v) => [v.value, day(v.firstSeen)]));
      if (uniqueValues > topValues.length) e.versions_cut = true;
    },
  },
};
