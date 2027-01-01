// What to write to read the errors or the alerts of each tool that `ppc incidents` knows, for the settings panel: the same commands as the
// table of docs/incidents.md (a test holds them together). What goes between < and > is the person's. `sign`: how to sign in only to read.

const FILE = 'An API key that can only read, in a file for curl -K outside the repository.';
export const RECIPES = [
  { name: 'Sentry', clue: 'sentry', of: 'errors', command: 'sentry issue list <org>/<project> --query is:unresolved --limit 100 --fresh --json', sign: 'Sign in with: sentry auth login --read-only' },
  { name: 'Datadog', clue: 'datadog', of: 'errors', command: 'pup --read-only error-tracking issues search --persona BACKEND --from 7d --limit 100', sign: 'Sign in with: pup auth login, scope error_tracking_read' },
  { name: 'Cloudflare Workers', clue: 'cloudflare', of: 'errors', command: "curl -sf -K <file> 'https://api.cloudflare.com/client/v4/accounts/<account>/workers/observability/issues?status=active&perPage=100'", sign: FILE },
  { name: 'Datadog', clue: 'datadog', of: 'alerts', command: 'pup --read-only monitors list --limit 1000', sign: 'Sign in with: pup auth login, scope monitors_read' },
  { name: 'Grafana', of: 'alerts', command: 'gcx alert rules list --limit 0 -o json', sign: 'With a service account that has the Viewer role.' },
  { name: 'Prometheus', of: 'alerts', command: "curl -sf 'http://<host>:9090/api/v1/rules?type=alert'", sign: 'It usually needs no key.' },
  { name: 'Alertmanager', of: 'alerts', command: 'amtool alert query --active --silenced -o json', sign: 'Its address goes in the settings of amtool.' },
  { name: 'PagerDuty', of: 'alerts', command: "curl -gsf -K <file> 'https://api.pagerduty.com/incidents?date_range=all&statuses[]=triggered&statuses[]=acknowledged&limit=100'", sign: FILE },
  { name: 'CloudWatch', clue: 'aws-core', of: 'alerts', command: 'aws cloudwatch describe-alarms --alarm-types MetricAlarm CompositeAlarm LogAlarm --output json', sign: 'With a role that can only cloudwatch:DescribeAlarms.' },
  { name: 'Elastic', of: 'alerts', command: "curl -sf -K <file> 'https://<kibana>/api/alerting/rules/_find?per_page=100'", sign: FILE },
  { name: 'Google Cloud', of: 'alerts', command: 'gcloud monitoring alerts list --format=json --project <id> ;; gcloud monitoring policies list --format=json --project <id>', sign: 'With an account that has the role Monitoring Viewer.' },
  { name: 'Oracle Cloud', of: 'alerts', command: 'oci monitoring alarm-status list-alarms-status --compartment-id <tenancy> --compartment-id-in-subtree true --all --output json', sign: 'With a user that can only read alarms.' },
  { name: 'Azure', clue: 'azure', of: 'alerts', command: "az rest --url '/subscriptions/{subscriptionId}/providers/Microsoft.AlertsManagement/alerts?api-version=2019-03-01&monitorCondition=Fired&timeRange=30d&pageCount=250'", sign: 'With an account that has the role Monitoring Reader.' },
  { name: 'Vercel', clue: 'vercel', of: 'alerts', command: 'vercel alerts --project <name> --since 7d --limit 100 --json', sign: 'Sign in with: vercel login' },
];

/** The ones that read errors or alerts, with the tools that the project already uses first. `clues`: names of the catalog found in it. */
export const recipesFor = (of, clues = []) => RECIPES.filter((r) => r.of === of).map(({ name, clue, command, sign }) => ({ name, command, sign, ...(clue && clues.includes(clue) ? { used: true } : {}) }))
  .sort((a, b) => Boolean(b.used) - Boolean(a.used));

/** The part of a command that was left to fill in, or null. */
export const toFill = (command) => /<[a-z]+>/.exec(command)?.[0] ?? null;
