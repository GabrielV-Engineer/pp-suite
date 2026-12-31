// Grafana: `gcx alert rules list --limit 0 -o json`.
import { isObject } from './common.mjs';
import { readRules } from './rules.mjs';

const CUT = 50;

export default {
  name: 'Grafana',
  reads: (data, command) => Array.isArray(data) && (data.length ? data.every((x) => isObject(x) && 'rules' in x) : /\bgcx\b.*\balert rules list\b/.test(command)),
  signals: (groups, { now, command }) => readRules(groups, { source: 'Grafana', now, filtered: /--state\b/.test(command), refOf: (r, group, name) => (r.uid ? `grafana:${r.uid}` : `grafana:${group.file ?? ''}/${group.name ?? ''}/${name}`) }),
  warns: (command, data) => [
    ...(data.length === CUT && !/--limit[ =]0(\s|$)/.test(command) ? [`Grafana gave exactly ${CUT} groups of rules, which is where gcx cuts without saying it: add --limit 0 to the command`] : []),
    ...(/\bgcx\b.*\balert\b/.test(command) && /--state\b/.test(command) ? ['the command asks Grafana for one state only, so a rule with no data does not show: take --state out of it'] : []),
  ],
};
