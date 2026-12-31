// Oracle Cloud: `oci monitoring alarm-status list-alarms-status --compartment-id <tenancy> --compartment-id-in-subtree true --all --output json`.
import { bad, day, isObject, oneLine, signal, together } from './common.mjs';

const LIST = /\boci\b.*\balarm-status list-alarms-status\b/;
const isStatus = (x) => isObject(x) && 'timestamp-triggered' in x && 'display-name' in x;
/** With --status, an empty list says that no alarm is in that state, and not that there is none. */
const none = (command) => (/--status\b/.test(command) ? [] : ['Oracle Cloud has no alarm in that compartment, so nobody is watching']);
const oneState = (command) => (LIST.test(command) && /--status\b/.test(command) ? ['the command asks Oracle Cloud for one state only, so a suppressed alarm does not show: take --status out of it'] : []);

export default {
  name: 'Oracle Cloud',
  reads: (data, command) => isObject(data) && Array.isArray(data.data) && (data.data.length ? data.data.every(isStatus) : LIST.test(command)),
  // oci prints nothing at all when there is no alarm, and ends well
  empty: (command) => (LIST.test(command) && !/[|;&]/.test(command) ? { list: [], blind: [...oneState(command), ...none(command)] } : null),
  signals(data, { command, now }) {
    const blind = data['opc-next-page'] ? ['Oracle Cloud has more alarms than it gave: add --all to the command'] : [];
    if (!data.data.length) blind.push(...none(command));
    const firing = [];
    for (const a of data.data) {
      const title = oneLine(a['display-name']);
      if (!title || !a.status) bad('an alarm of Oracle Cloud has no name or no status');
      if (a.status === 'OK') continue;
      if (a.status !== 'FIRING') {
        blind.push(`the alarm "${title}" of Oracle Cloud ${a.status === 'SUSPENDED' ? 'is suppressed' : 'is in a state ppc does not know'}: whether what it watches is right is not known`);
        continue;
      }
      // the region and the name, never the id
      const region = /^ocid1\.alarm\.[^.]*\.([\w-]+)\./.exec(a.id ?? '')?.[1];
      firing.push(signal({ ref: oneLine(`oracle:${region ? `${region}/` : ''}${title}`, 300), kind: 'alert', source: 'Oracle Cloud', source_state: 'firing', title, severity: oneLine(a.severity, 40), first_seen: day(a['timestamp-triggered']), last_seen: new Date(now).toISOString() }));
    }
    return { list: together(firing), blind };
  },
  warns: oneState,
};
