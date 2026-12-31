// Vercel: `vercel alerts --project <name> --since 7d --limit 100 --json`.
import { code, instant, isObject, oneLine, optionOf, signal, together } from './common.mjs';

const LIST = /\b(vercel|vc)(@\S+)? alerts\b/;
/** Vercel opens another group when the same thing fails again: what stays the same is what it watches, or its title apart from the numbers. */
function refOf(g, type, title) {
  const d = g.alerts?.[0]?.data ?? {};
  const what = d.route || d.ruleId ? [d.ruleId, d.route, d.statusGroup] : [title.replace(/\d+([.,]\d+)*/g, '#').toLowerCase()];
  return `vercel:${type}/${code([g.projectId, ...what].join(' '))}`;
}
function stateOf(g) {
  const did = (type) => g.actions?.find?.((a) => a?.type === type);
  return did('muted')?.coverage === 'all' ? 'silenced' : g.ack || did('acknowledge') ? 'acknowledged' : 'firing';
}

export default {
  name: 'Vercel',
  reads: (data, command) => isObject(data) && Array.isArray(data.groups) && (data.groups.length ? data.groups.every((g) => isObject(g) && Array.isArray(g.alerts)) : LIST.test(command)),
  signals({ groups }, { command, now }) {
    const list = together(groups.filter((g) => String(g.status).toLowerCase() !== 'resolved').map((g) => {
      const first = g.alerts[0] ?? {};
      const type = /^\w{1,60}$/.exec(g.type ?? first.type ?? '')?.[0] ?? 'alert';
      const title = oneLine(g.title ?? first.title) ?? type;
      return signal({ ref: refOf(g, type, title), kind: 'alert', source: 'Vercel', source_state: stateOf(g), title, severity: oneLine(g.level ?? first.level, 40), first_seen: instant(g.recordedStartedAt ?? first.recordedStartedAt ?? first.startedAt), last_seen: new Date(now).toISOString() });
    }));
    const most = Number(optionOf(command, 'limit'));
    return { list, blind: most > 0 && groups.length >= most ? [`Vercel gave as many alerts as the command asks for (${most}), so it may have more: raise --limit (100 at most), or take fewer days with --since`] : [] };
  },
  warns: (command) => (LIST.test(command) ? [
    ...(/\s(--since|-s)\b/.test(command) ? [] : ['the command looks at the alerts of the last day only, so one that began before does not show: add --since 7d']),
    ...(optionOf(command, 'limit') ? [] : ['the command does not say how many alerts it wants, and Vercel does not say when it cuts: add --limit 100']),
  ] : []),
};
