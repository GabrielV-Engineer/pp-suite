// Google Cloud Monitoring: `gcloud monitoring alerts list --format=json`, and `gcloud monitoring policies list --format=json` for who watches.
import { bad, day, isObject, oneLine, optionOf, signal, together } from './common.mjs';

const isAlert = (x) => isObject(x) && /^projects\/[^/]+\/alerts\//.test(x.name ?? '');
const isPolicy = (x) => isObject(x) && /^projects\/[^/]+\/alertPolicies\//.test(x.name ?? '');
const ALERTS = /\bmonitoring alerts list\b/;
const POLICIES = /\bmonitoring policies list\b/;

/** Google gives an alert for each thing that fails: what stays the same is its policy. The number of a project is not written. */
function fromAlerts(alerts, now) {
  return together(alerts.filter((a) => a.state !== 'CLOSED').map((a) => {
    const title = oneLine(a.policy?.displayName);
    if (!title) bad('an alert of Google Cloud has no name of its policy');
    const project = a.name.split('/')[1];
    const severity = a.policy.severity === 'SEVERITY_UNSPECIFIED' ? null : oneLine(a.policy.severity, 40);
    return signal({ ref: oneLine(`gcloud:${/^\d+$/.test(project) ? '' : `${project}/`}${title}`, 300), kind: 'alert', source: 'Google Cloud', source_state: 'firing', title, severity, first_seen: day(a.openTime), last_seen: new Date(now).toISOString() });
  }));
}

const fromPolicies = (policies) => policies.flatMap((p) => {
  const why = p.enabled === false ? 'is disabled' : p.validity?.code ? 'is not valid, so it opens no alert' : null;
  return why ? [`the policy "${oneLine(p.displayName) ?? 'without a name'}" of Google Cloud ${why}: whether what it watches is right is not known`] : [];
});

export default {
  name: 'Google Cloud',
  reads: (data, command) => Array.isArray(data) && (data.length ? data.every(isAlert) || data.every(isPolicy) : ALERTS.test(command) || POLICIES.test(command)),
  signals(data, { command, now }) {
    const policies = data.length ? data.every(isPolicy) : POLICIES.test(command);
    if (policies) return { list: [], blind: data.length ? fromPolicies(data) : ['Google Cloud has no alert policy in that project, so nobody is watching'] };
    // gcloud asks for one page, drops the sign that there are more, and ends well
    const most = Math.min(...['limit', 'page-size'].map((x) => Number(optionOf(command, x))).filter((n) => n > 0), 1000);
    return { list: fromAlerts(data, now), blind: data.length >= most ? [`gcloud gave ${data.length} alerts, which is where it cuts without saying it, and older ones that are still open may be missing: list only the open ones in a script of the project, with --filter='state="OPEN"'`] : [] };
  },
};
