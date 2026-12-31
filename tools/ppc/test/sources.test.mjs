import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSignals } from '../src/signals.mjs';
import { SOURCES } from '../src/sources/index.mjs';
import { incidents, renderIncidents } from '../src/incidents.mjs';
import { decideStandard, LifecycleError } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { askFor } from '../src/decisions.mjs';
import { productionProblem } from '../src/standards.mjs';
import { repo } from './helpers.mjs';

// The tools a team uses together (docs/incidents.md, "From a monitoring tool"). The shapes were read on 2026-12-31 in each tool's own source
// or published schema: DataDog/pup, prometheus/prometheus, prometheus/alertmanager, PagerDuty/api-schema, boto/botocore, elastic/kibana,
// monitoring.googleapis.com (discovery v3), oracle/oci-cli, Azure/azure-rest-api-specs, cloudflare/api-schemas, vercel/vercel.
// Every value here is invented.

const NOW = Date.parse('2026-12-31T12:00:00Z');
const read = (value, command = '') => readSignals(typeof value === 'string' ? value : JSON.stringify(value), { now: NOW, command });
const SINCE = '2026-12-31T11:30:00.000Z';

// ── one of each, failing ─────────────────────────────────────────

const issueId = '0f1e2d3c-1111-4222-8333-abcdefabcdef';
const ddSearch = (...ids) => ({ status: 'success', data: ids.map((id) => ({ attributes: { impacted_sessions: 3, impacted_users: 2, total_count: 82 }, id, relationships: { issue: { data: { id, type: 'issue' } } }, type: 'error_tracking_search_result' })), metadata: { command: 'error-tracking issues search' } });
const monitor = (over = {}) => ({ id: 123456789, name: 'Checkout is slow', overall_state: 'Alert', overall_state_modified: SINCE, options: { silenced: {} }, matching_downtimes: [], priority: 2, type: 'query alert', query: 'q', tags: [], ...over });
const ddMonitors = (...data) => ({ status: 'success', data, metadata: { command: 'monitors list', truncated: false, count: data.length } });
const promRule = (over = {}) => ({ state: 'firing', name: 'CheckoutSlow', query: 'q > 1', duration: 60, labels: { severity: 'page' }, annotations: { runbook_url: 'https://example.com/run' }, health: 'ok', type: 'alerting', alerts: [{ labels: { alertname: 'CheckoutSlow', route: '/pay' }, annotations: {}, state: 'firing', activeAt: SINCE, value: '3e+00' }], ...over });
const prom = (...rules) => ({ status: 'success', data: { groups: [{ name: 'shop', file: '/etc/r.yml', interval: 60, limit: 0, rules }] } });
const amAlert = (status = {}, over = {}) => ({ annotations: { summary: 'x' }, receivers: [{ name: 'team' }], fingerprint: 'ab12', startsAt: SINCE, updatedAt: SINCE, endsAt: '2026-12-31T12:04:00Z', status: { state: 'active', silencedBy: [], inhibitedBy: [], mutedBy: [], ...status }, labels: { alertname: 'CheckoutSlow', severity: 'page' }, generatorURL: 'http://prom/graph', ...over });
const pdIncident = (over = {}) => ({ id: 'PT4KHLK', type: 'incident', incident_number: 1234, title: 'Checkout p95 is 3200 ms', created_at: SINCE, status: 'triggered', service: { id: 'PIJ90N7', summary: 'Shop' }, urgency: 'high', html_url: 'https://acme.pagerduty.com/incidents/PT4KHLK', ...over });
const pd = (...incidents) => ({ incidents, limit: 100, offset: 0, total: null, more: false });
const alarm = (over = {}) => ({ AlarmName: 'checkout-slow', AlarmArn: 'arn:aws:cloudwatch:us-east-1:123456789012:alarm:checkout-slow', StateValue: 'ALARM', StateUpdatedTimestamp: '2026-12-31T11:40:00Z', StateTransitionedTimestamp: SINCE, ActionsEnabled: true, AlarmActions: ['arn:aws:sns:us-east-1:123456789012:page'], ...over });
const cw = (...MetricAlarms) => ({ MetricAlarms, CompositeAlarms: [], LogAlarms: [] });
const elRule = (over = {}) => ({ id: '3583a470-74f6-11ed-9801-35303b735aef', name: 'Checkout is slow', enabled: true, mute_all: false, muted_alert_ids: [], execution_status: { status: 'active', last_execution_date: SINCE }, last_run: { outcome: 'succeeded', alerts_count: { active: 2, new: 0, recovered: 0, ignored: 0 } }, ...over });
const el = (...data) => ({ page: 1, per_page: 100, total: data.length, data });
const gcAlert = (over = {}, policy = {}) => ({ name: 'projects/shop/alerts/9197795611871994069', state: 'OPEN', openTime: SINCE, policy: { name: 'projects/shop/alertPolicies/352803701119459797', displayName: 'Checkout is slow', severity: 'CRITICAL', ...policy }, resource: { type: 'global', labels: { project_id: 'shop' } }, metric: { type: 'custom.googleapis.com/lat', labels: { route: '/pay' } }, ...over });
const gcPolicy = (over = {}) => ({ name: 'projects/shop/alertPolicies/352803701119459797', displayName: 'Checkout is slow', enabled: true, conditions: [], combiner: 'OR', ...over });
const ocAlarm = (over = {}) => ({ 'alarm-summary': 'Alarm "x" is in a "FIRING" state', 'display-name': 'Checkout is slow', id: 'ocid1.alarm.oc1.iad.exampleuniqueid', 'rule-name': 'BASE', severity: 'CRITICAL', status: 'FIRING', suppression: null, 'timestamp-triggered': SINCE, ...over });
const oc = (...data) => ({ data });
const SUB = '/subscriptions/00000000-1111-4222-8333-444444444444';
const azAlert = (over = {}) => ({ id: `${SUB}/providers/Microsoft.AlertsManagement/alerts/66114d64-d9d9-478b-95c9-b789d6502100`, name: 'Checkout is slow', type: 'Microsoft.AlertsManagement/alerts', properties: { essentials: { severity: 'Sev1', signalType: 'Metric', alertState: 'New', monitorCondition: 'Fired', monitorService: 'Platform', alertRule: `${SUB}/resourceGroups/shop-rg/providers/microsoft.insights/metricAlerts/checkout-slow`, startDateTime: SINCE, lastModifiedDateTime: SINCE, actionStatus: { isSuppressed: false }, ...over } } });
const az = (...value) => ({ value });
const cfIssue = (over = {}) => ({ id: 'iss_7f3a', service: 'shop-api', title: 'TypeError: total is undefined', type: 'exception', status: 'active', statusUpdated: Date.parse(SINCE), count: 7, firstObserved: Date.parse(SINCE), lastObserved: NOW, created: Date.parse(SINCE), updated: NOW, activity: [], ...over });
const cf = (...result) => ({ success: true, errors: [], messages: [{ message: 'Successful request' }], result, result_info: { page: 1, per_page: 100, count: result.length, total_count: result.length, total_pages: 1 } });
const vcGroup = (over = {}, data = {}) => ({ id: 'ag_abc123', projectId: 'prj_abc', title: 'Errors on /api/pay', type: 'error_anomaly', status: 'active', level: 'critical', recordedStartedAt: Date.parse(SINCE), alerts: [{ id: 'al_1', type: 'error_anomaly', status: 'active', startedAt: Date.parse(SINCE), data: { route: '/api/pay', statusGroup: '5xx', ...data } }], actions: [], ack: null, ...over });
const vc = (...groups) => ({ groups });

const CW = 'aws cloudwatch describe-alarms --alarm-types MetricAlarm CompositeAlarm LogAlarm --output json';
const AM = 'amtool alert query --active --silenced -o json';
const PD = "curl -gsf -K ops/pd.conf 'https://api.pagerduty.com/incidents?date_range=all&statuses[]=triggered&statuses[]=acknowledged&limit=100'";
const GC = 'gcloud monitoring alerts list --format=json --project shop';
const GCP = 'gcloud monitoring policies list --format=json --project shop';
const OC = 'oci monitoring alarm-status list-alarms-status --compartment-id ocid1.tenancy.oc1..example --compartment-id-in-subtree true --all --output json';
const AZ = "az rest --url '/subscriptions/{subscriptionId}/providers/Microsoft.AlertsManagement/alerts?api-version=2019-03-01&monitorCondition=Fired&timeRange=30d&pageCount=250'";
const CF = "curl -sf -K ops/cf.conf 'https://api.cloudflare.com/client/v4/accounts/example/workers/observability/issues?status=active&perPage=100'";
const VC = 'vercel alerts --project shop --since 7d --limit 100 --json';
const DD = 'pup --read-only error-tracking issues search --persona BACKEND --state OPEN --from 7d --limit 100';
const CASES = [
  { name: 'Sentry', command: 'sentry issue list a/b --fresh --json', failing: { data: [{ shortId: 'SHOP-1', count: '7', title: 'x', status: 'unresolved', firstSeen: SINCE, lastSeen: SINCE }], hasMore: false }, kind: 'error', ref: 'sentry:SHOP-1' },
  { name: 'Grafana', command: 'gcx alert rules list --limit 0 -o json', failing: [{ name: 'g', file: 'f', rules: [{ ...promRule(), uid: 'slow', alerts: [{ state: 'Alerting', activeAt: SINCE, value: '3', labels: {} }] }] }], kind: 'alert', ref: 'grafana:slow' },
  { name: 'Datadog', command: DD, failing: ddSearch(issueId), kind: 'error', ref: `datadog:${issueId}` },
  { name: 'Datadog', command: 'pup --read-only monitors list --limit 1000', failing: ddMonitors(monitor()), kind: 'alert', ref: 'datadog:monitor/123.456.789' },
  { name: 'Prometheus', command: "curl -sf 'http://prom:9090/api/v1/rules?type=alert'", failing: prom(promRule()), kind: 'alert', ref: 'prometheus:CheckoutSlow' },
  { name: 'Prometheus', command: AM, failing: [amAlert()], kind: 'alert', ref: 'prometheus:CheckoutSlow' },
  { name: 'PagerDuty', command: PD, failing: pd(pdIncident()), kind: 'alert', ref: /^pagerduty:PIJ90N7\/[0-9a-f]{8}$/ },
  { name: 'CloudWatch', command: CW, failing: cw(alarm()), kind: 'alert', ref: 'cloudwatch:us-east-1/checkout-slow' },
  { name: 'Elastic', command: "curl -sf -K ops/kibana.conf 'https://kibana.example.com/api/alerting/rules/_find?per_page=100'", failing: el(elRule()), kind: 'alert', ref: 'elastic:3583a470-74f6-11ed-9801-35303b735aef' },
  { name: 'Google Cloud', command: GC, failing: [gcAlert()], kind: 'alert', ref: 'gcloud:shop/Checkout is slow' },
  { name: 'Oracle Cloud', command: OC, failing: oc(ocAlarm()), kind: 'alert', ref: 'oracle:iad/Checkout is slow' },
  { name: 'Azure', command: AZ, failing: az(azAlert()), kind: 'alert', ref: 'azure:shop-rg/checkout-slow' },
  { name: 'Cloudflare', command: CF, failing: cf(cfIssue()), kind: 'error', ref: 'cloudflare:shop-api/iss_7f3a' },
  { name: 'Vercel', command: VC, failing: vc(vcGroup()), kind: 'alert', ref: /^vercel:error_anomaly\/[0-9a-f]{8}$/ },
];

// ── what every tool owes, the ones to come too ───────────────────

for (const c of CASES) {
  test(`every source: ${c.name} (${c.kind}) gives one signal with what is needed, and no warning for the command its guide names`, () => {
    const { list, blind } = read(c.failing, c.command);
    assert.deepEqual(blind, []);
    assert.equal(list.length, 1);
    const [e] = list;
    assert.deepEqual([e.source, e.kind], [c.name, c.kind]);
    if (c.ref instanceof RegExp) assert.match(e.ref, c.ref);
    else assert.equal(e.ref, c.ref);
    if (c.kind === 'alert') assert.ok(e.title && ['firing', 'acknowledged'].includes(e.source_state));
    else assert.ok(e.times > 0);
    assert.doesNotMatch(e.ref, /\b\d{9,}\b|@/, 'a ref goes to the register, which refuses a long number');
    assert.deepEqual(read(c.failing, c.command).list[0].ref, e.ref, 'the same thing keeps its ref');
  });
}

test('every source: the commands the guide names can be registered', () => {
  for (const c of [...CASES.map((x) => x.command), GCP]) assert.equal(productionProblem(c, 'alerts'), null, c);
});

test('every source is in the contract test above, so a new one cannot come without it', () => {
  assert.deepEqual([...new Set(CASES.map((c) => c.name))].sort(), SOURCES.map((s) => s.name).sort());
});

test('a tool that answers something else, or an error, is refused and never reads as nothing', () => {
  for (const x of ['', 'Unauthorized', { status: 'error', errorType: 'x', error: 'y' }, { error: { message: 'No' } }, { errors: ['Forbidden'] }, { statusCode: 403 }, { success: false, errors: [{ message: 'Forbidden' }], messages: [], result: null }, { error: { code: 'AuthorizationFailed', message: 'x' } }]) assert.throws(() => read(x), LifecycleError, JSON.stringify(x));
});

// ── Datadog ──────────────────────────────────────────────────────

test('datadog: pup prints nothing when there is nothing, which for monitors means that nobody watches', () => {
  assert.deepEqual(read('', DD), { list: [], blind: [] });
  const { list, blind } = read('', 'pup monitors list --limit 1000');
  assert.deepEqual(list, []);
  assert.match(blind[0], /no monitor/);
  assert.throws(() => read('', 'cat x | pup'), LifecycleError);
});

test('datadog: a list as long as its limit may be cut, and pup does not say it', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => `id-${i}`);
  assert.match(read(ddSearch(...ids(10)), 'pup error-tracking issues search --persona ALL --from 7d').blind[0], /10.*--limit/, 'ten is its default');
  assert.deepEqual(read(ddSearch(...ids(9)), 'pup error-tracking issues search --persona ALL --from 7d').blind, []);
  assert.match(read(ddSearch(...ids(100)), DD.replace('--limit 100', '--limit 500')).blind[0], /100/, 'the service gives no more than 100');
  assert.match(read(ddMonitors(monitor(), monitor({ id: 2 })), 'pup monitors list --limit 2').blind[0], /--limit/);
});

test('datadog: a search with no --from looks at one day only, and says so', () => {
  assert.match(read(ddSearch(issueId), 'pup error-tracking issues search --persona ALL --limit 100').blind[0], /last day/);
});

test('datadog: a monitor with no data is not a quiet one; a muted one is silenced', () => {
  const { list, blind } = read(ddMonitors(monitor({ name: 'A', overall_state: 'No Data' }), monitor({ id: 2, overall_state: 'OK' }), monitor({ id: 3, name: 'M', options: { silenced: { '*': null } } }), monitor({ id: 4, name: 'D', matching_downtimes: [{ id: 1 }] }), monitor({ id: 5, name: 'W', overall_state: 'Warn' }), monitor({ id: 6, name: 'N', options: { silenced: { 'host:a': null } } })), 'pup monitors list --limit 1000');
  assert.deepEqual(list.map((e) => [e.title, e.source_state]), [['M', 'silenced'], ['D', 'silenced'], ['W', 'firing'], ['N', 'firing']], 'muting one host does not mute the monitor');
  assert.equal(blind.length, 1);
  assert.match(blind[0], /"A" of Datadog has no data/);
});

// ── Prometheus and Alertmanager ──────────────────────────────────

test('prometheus: what is not evaluated is told, several rules of one name are one signal, and a cut list says so', () => {
  const twice = prom(promRule(), promRule({ labels: { severity: 'warn' } }), promRule({ name: 'Broken', state: 'inactive', health: 'err', alerts: [] }), promRule({ name: 'Early', state: 'unknown', health: 'unknown', alerts: [] }), promRule({ name: 'Wait', state: 'pending' }), { type: 'recording', name: 'r', health: 'ok' });
  const { list, blind } = read(twice);
  assert.deepEqual(list.map((e) => [e.ref, e.series]), [['prometheus:CheckoutSlow', 2]]);
  assert.match(blind.join('\n'), /"Broken" of Prometheus could not be evaluated[\s\S]*"Early" of Prometheus/);
  assert.match(read({ status: 'success', data: { groups: [], groupNextToken: 'x' } }).blind[0], /more groups/);
  assert.match(read(prom()).blind[0], /no alert rule/);
});

test('alertmanager: a silenced alert is known; one series still firing is not', () => {
  const silenced = amAlert({ state: 'suppressed', silencedBy: ['s1'] });
  assert.equal(read([silenced], AM).list[0].source_state, 'silenced');
  assert.equal(read([amAlert({ state: 'suppressed', inhibitedBy: ['f'] })], AM).list[0].source_state, 'silenced');
  const both = read([silenced, amAlert({}, { fingerprint: 'cd' })], AM).list;
  assert.deepEqual(both.map((e) => [e.source_state, e.series]), [['firing', 1]]);
  assert.match(read([amAlert()], 'amtool alert query -o json').blind[0], /--silenced/);
});

// ── PagerDuty ────────────────────────────────────────────────────

test('pagerduty: each time it fires is another incident there and the same one here', () => {
  const { list } = read(pd(pdIncident(), pdIncident({ id: 'PX', title: 'Checkout p95 is 4100 ms', status: 'acknowledged', created_at: '2026-12-31T11:50:00Z' }), pdIncident({ id: 'PY', title: 'Disk', status: 'resolved' })), PD);
  assert.deepEqual(list.map((e) => [e.series, e.source_state, e.first_seen]), [[2, 'firing', SINCE]], 'somebody took one of the two; a resolved one is over');
  assert.equal(read(pd(pdIncident({ status: 'acknowledged' })), PD).list[0].source_state, 'acknowledged');
});

test('pagerduty: a cut list and one that forgets what is older than a month say so', () => {
  assert.match(read({ ...pd(pdIncident()), more: true }, PD).blind[0], /more/);
  assert.match(read(pd(), PD.replace('date_range=all&', '')).blind[0], /month/);
});

// ── CloudWatch ───────────────────────────────────────────────────

test('cloudwatch: no data and a failed evaluation are not right; an alarm that only scales is no incident', () => {
  const scaling = alarm({ AlarmName: 'TargetTracking-x-AlarmLow', AlarmActions: ['arn:aws:autoscaling:us-east-1:123456789012:scalingPolicy:x'] });
  const { list, blind } = read({ ...cw(alarm({ AlarmName: 'n', StateValue: 'INSUFFICIENT_DATA' }), alarm({ AlarmName: 'e', StateValue: 'OK', EvaluationState: 'EVALUATION_ERROR' }), scaling, alarm({ AlarmName: 'ok', StateValue: 'OK' })), CompositeAlarms: [alarm({ AlarmName: 'shop-down', AlarmArn: 'arn:aws:cloudwatch:eu-west-1:123456789012:alarm:shop-down' })] }, CW);
  assert.deepEqual(list.map((e) => [e.ref, e.first_seen]), [['cloudwatch:eu-west-1/shop-down', SINCE]]);
  assert.match(blind.join('\n'), /"n" of CloudWatch has no data[\s\S]*"e" of CloudWatch could not be evaluated/);
});

test('cloudwatch: what the command leaves out is told, and so is a cut list', () => {
  assert.match(read(cw(alarm()), 'aws cloudwatch describe-alarms --output json').blind.join('\n'), /--alarm-types/);
  assert.match(read(cw(alarm()), `${CW} --state-value ALARM`).blind.join('\n'), /--state-value/);
  assert.match(read({ ...cw(alarm()), NextToken: 'x' }, CW).blind[0], /more/);
  assert.match(read(cw(), CW).blind[0], /no alarm/);
});

// ── Elastic ──────────────────────────────────────────────────────

test('elastic: a disabled rule and one that failed are not right, a muted one is silenced, and a cut list says so', () => {
  const { list, blind } = read(el(elRule({ name: 'off', enabled: false }), elRule({ id: 'b', name: 'bad', execution_status: { status: 'error' } }), elRule({ id: 'c', name: 'm', mute_all: true }), elRule({ id: 'd', name: 'ok', execution_status: { status: 'ok' }, last_run: { outcome: 'succeeded', alerts_count: { active: 0 } } })));
  assert.deepEqual(list.map((e) => [e.ref, e.source_state, e.series]), [['elastic:c', 'silenced', 2]]);
  assert.match(blind.join('\n'), /"off" of Elastic is disabled[\s\S]*"bad" of Elastic could not be evaluated/);
  assert.match(read({ ...el(elRule()), total: 150 }).blind[0], /150/);
});

// ── Google Cloud ─────────────────────────────────────────────────

test('google cloud: the alerts of one policy are one signal, and a closed one is over', () => {
  const { list } = read([gcAlert(), gcAlert({ openTime: '2026-12-31T11:00:00Z' }), gcAlert({ state: 'CLOSED' }, { displayName: 'Old' })], GC);
  assert.deepEqual(list.map((e) => [e.title, e.series, e.first_seen, e.severity]), [['Checkout is slow', 2, '2026-12-31T11:00:00.000Z', 'CRITICAL']]);
  assert.equal(read([gcAlert({ name: 'projects/123456789012/alerts/1' })], GC).list[0].ref, 'gcloud:Checkout is slow', 'the number of a project is not written');
});

test('google cloud: gcloud cuts at a page and ends well without saying it', () => {
  assert.match(read([gcAlert(), gcAlert()], `${GC} --page-size=2`).blind[0], /2 alerts/);
  assert.match(read([gcAlert(), gcAlert()], `${GC} --limit 2`).blind[0], /2 alerts/);
  assert.match(read(Array.from({ length: 1000 }, () => gcAlert()), GC).blind[0], /1000 alerts/);
  assert.deepEqual(read([gcAlert()], `${GC} --page-size=2`).blind, []);
});

test('google cloud: no alert is nothing open; no policy, one that is off and an invalid one are not all well', () => {
  assert.deepEqual(read([], GC), { list: [], blind: [] });
  assert.match(read([], GCP).blind[0], /no alert policy/);
  assert.deepEqual(read([gcPolicy()], GCP), { list: [], blind: [] });
  const { list, blind } = read([gcPolicy({ displayName: 'Off', enabled: false }), gcPolicy({ displayName: 'Bad', validity: { code: 3, message: 'x' } })], GCP);
  assert.deepEqual(list, []);
  assert.match(blind.join('\n'), /"Off" of Google Cloud is disabled[\s\S]*"Bad" of Google Cloud is not valid/);
});

// ── Oracle Cloud ─────────────────────────────────────────────────

test('oracle: the command prints nothing when there is no alarm, which means that nobody watches', () => {
  assert.match(read('', OC).blind[0], /no alarm/);
  assert.match(read(oc(), OC).blind[0], /no alarm/);
  assert.throws(() => read('', `${OC} | cat`), LifecycleError);
  assert.doesNotMatch(read('', `${OC} --status FIRING`).blind.join('\n'), /no alarm/);
  assert.match(read('', `${OC} --status FIRING`).blind[0], /--status/);
});

test('oracle: a suppressed alarm is not evaluated, so it is not known; two of one name are one signal', () => {
  const { list, blind } = read(oc(ocAlarm(), ocAlarm({ id: 'ocid1.alarm.oc1.iad.other' }), ocAlarm({ 'display-name': 'Quiet', status: 'OK' }), ocAlarm({ 'display-name': 'Muted', status: 'SUSPENDED' }), ocAlarm({ 'display-name': 'Odd', status: 'X' })), OC);
  assert.deepEqual(list.map((e) => [e.title, e.series]), [['Checkout is slow', 2]]);
  assert.equal(blind.length, 2);
  assert.match(blind.join('\n'), /"Muted" of Oracle Cloud is suppressed[\s\S]*"Odd" of Oracle Cloud/);
});

test('oracle: a cut list says so', () => {
  assert.match(read({ ...oc(ocAlarm()), 'opc-next-page': 'MQ' }, OC.replace(' --all', '')).blind[0], /--all/);
});

// ── Azure ────────────────────────────────────────────────────────

test('azure: the alerts of one rule are one signal, taken only when every one of them is', () => {
  const taken = azAlert({ alertState: 'Acknowledged', startDateTime: '2026-12-31T11:00:00Z' });
  assert.deepEqual(read(az(azAlert(), taken), AZ).list.map((e) => [e.source_state, e.series, e.first_seen, e.severity]), [['firing', 2, '2026-12-31T11:00:00.000Z', 'Sev1']]);
  assert.equal(read(az(taken), AZ).list[0].source_state, 'acknowledged');
  assert.equal(read(az(azAlert({ alertState: 'Closed' })), AZ).list[0].source_state, 'resolved');
  assert.equal(read(az(azAlert({ actionStatus: { isSuppressed: true } })), AZ).list[0].source_state, 'silenced');
  assert.deepEqual(read(az(azAlert({ monitorCondition: 'Resolved' })), AZ), { list: [], blind: [] });
});

test('azure: the rule can come by its name, by an address or not at all, and no number of a subscription is written', () => {
  const ref = (alertRule) => read(az(azAlert({ alertRule, targetResourceGroup: 'shop-rg' })), AZ).list[0].ref;
  assert.equal(ref('disk'), 'azure:shop-rg/disk');
  assert.equal(ref('https://portal.example.com/x?y='), 'azure:shop-rg/Checkout is slow');
  assert.equal(ref(undefined), 'azure:shop-rg/Checkout is slow');
});

test('azure: what comes from the activity log is never closed by Azure, and the entry says so', () => {
  assert.match(read(az(azAlert({ monitorService: 'ActivityLog Administrative', severity: 'Sev4' })), AZ).list[0].severity, /Sev4.*never closes/);
});

test('azure: a cut list, and a command that looks at one day or at one state, say so', () => {
  assert.match(read({ ...az(azAlert()), nextLink: 'https://management.azure.com/x' }, AZ).blind[0], /more alerts/);
  assert.match(read(az(), AZ.replace('&timeRange=30d', '')).blind[0], /last day/);
  assert.match(read(az(), AZ.replace('30d', '7d')).blind[0], /timeRange=30d/);
  assert.match(read(az(), `${AZ.slice(0, -1)}&alertState=New'`).blind[0], /alertState/);
  assert.deepEqual(read(az(), AZ), { list: [], blind: [] });
});

// ── Cloudflare ───────────────────────────────────────────────────

test('cloudflare: the state of an issue is kept, its dates may come in seconds, and a cut list says so', () => {
  const s = Date.parse(SINCE) / 1000;
  const { list } = read(cf(cfIssue({ firstObserved: s }), cfIssue({ id: 'b', status: 'ignored' }), cfIssue({ id: 'c', status: 'resolved' })), CF);
  assert.deepEqual(list.map((e) => [e.source_state, e.times, e.first_seen]), [['ongoing', 7, SINCE], ['archived', 7, SINCE], ['resolved', 7, SINCE]]);
  const cut = cf(cfIssue());
  cut.result_info.total_count = 150;
  assert.match(read(cut, CF).blind[0], /150/);
  assert.deepEqual(read(cf(), CF), { list: [], blind: [] });
  assert.match(read(cf(cfIssue({ id: '0123456789abcdef0123456789abcdef' })), CF).list[0].ref, /^cloudflare:shop-api\/[0-9a-f]{8}$/, 'the register refuses a long code');
});

// ── Vercel ───────────────────────────────────────────────────────

test('vercel: the same route that fails again is another group there and the same one here; a resolved one is over', () => {
  const { list } = read(vc(vcGroup(), vcGroup({ id: 'ag_2', title: 'Errors on /api/pay, 40%' }), vcGroup({ id: 'ag_3' }, { route: '/api/cart' }), vcGroup({ id: 'ag_4', status: 'resolved' }, { route: '/old' })), VC);
  assert.deepEqual(list.map((e) => e.series), [2, 1]);
  const custom = (id, title) => read(vc(vcGroup({ id, title, type: 'custom_alert' }, { route: undefined, statusGroup: undefined, ruleId: 'r1' })), VC).list[0].ref;
  assert.equal(custom('a', 'x 1'), custom('b', 'y 2'));
});

test('vercel: one that somebody took is taken, and one muted whole is silenced', () => {
  const state = (over) => read(vc(vcGroup(over)), VC).list[0].source_state;
  assert.equal(state({ ack: { timestamp: 1 } }), 'acknowledged');
  assert.equal(state({ actions: [{ type: 'acknowledge' }] }), 'acknowledged');
  assert.equal(state({ actions: [{ type: 'muted', coverage: 'all' }] }), 'silenced');
  assert.equal(state({ actions: [{ type: 'muted', coverage: 'partial' }] }), 'firing');
});

test('vercel: a command that looks at one day, and a list as long as its limit, say so', () => {
  assert.match(read(vc(), 'vercel alerts --project shop --limit 100 --json').blind[0], /last day/);
  assert.match(read(vc(), 'vercel alerts --project shop --since 7d --json').blind[0], /--limit/);
  assert.match(read(vc(vcGroup()), VC.replace('100', '1')).blind[0], /may have more/);
  assert.deepEqual(read(vc(), VC), { list: [], blind: [] });
});

// ── the ones that were there ─────────────────────────────────────

test('grafana: no rule at all is nobody watching, not all is well', () => {
  assert.match(read([], 'gcx alert rules list --limit 0 -o json').blind[0], /no alert rule/);
  assert.deepEqual(read([], 'cat alerts.json').blind, []);
});

// ── several tools at once, in a project ──────────────────────────

const FAKE = `#!/bin/sh
echo "$*" >> calls.log
case "$*" in *search*) cat search.json;; *"issues get"*) cat "issue-\${5}.json";; esac
`;
function project(t, commands) {
  const r = repo(t);
  r.write({ '.gitignore': '*.json\ncalls.log\n', 'ops/deploy.sh': 'true\n', 'ops/pup': FAKE });
  chmodSync(join(r.dir, 'ops/pup'), 0o755);
  decideStandard(r.dir, 'production', { adopt: 'on-approval', deploy: 'sh ops/deploy.sh', ...commands, by: 'Ana' });
  r.commit('production', {});
  const put = (file, value) => writeFileSync(join(r.dir, file), JSON.stringify(value));
  return { ...r, put, look: () => incidents(r.dir, loadProject(r.dir)) };
}

test('several tools: each command is read, and one that fails hides neither the others nor itself', (t) => {
  const p = project(t, { alerts: 'cat pd.json ;; cat cw.json ;; cat gone.json' });
  p.put('pd.json', pd(pdIncident()));
  p.put('cw.json', cw(alarm()));
  const found = p.look();
  assert.deepEqual(found.to_decide.map((e) => e.source).sort(), ['CloudWatch', 'PagerDuty']);
  assert.match(found.blind.join('\n'), /cat gone\.json/);
  const [a, b] = found.entries;
  assert.deepEqual([a.near, b.near], [[b.id], [a.id]], 'two tools that began to warn together may be telling of one incident');
});

test('several tools: a silence in Alertmanager counts for the rule Prometheus lists', (t) => {
  const p = project(t, { alerts: 'cat rules.json ;; cat am.json' });
  p.put('rules.json', prom(promRule()));
  p.put('am.json', [amAlert({ state: 'suppressed', silencedBy: ['s'] })]);
  const found = p.look();
  assert.deepEqual(found.blind, []);
  assert.deepEqual(found.entries.map((e) => [e.state, e.decided]), [['known', 'silenced in Prometheus']]);
});

test('several tools: the question shows each command, and each is judged by itself', (t) => {
  const p = project(t, {});
  const alerts = 'gcx alert rules list --limit 0 -o json ;; pup monitors list --limit 1000';
  const { question, options } = askFor(loadProject(p.dir), 'production', { alerts }).questions[0];
  assert.match(question, /`gcx alert rules list --limit 0 -o json` and `pup monitors list --limit 1000` list/);
  assert.match(options[0].label, / ;; pup monitors list/);
  assert.throws(() => decideStandard(p.dir, 'production', { alerts: 'true ;; curl --token abc', by: 'Ana' }), /secret/);
  assert.throws(() => decideStandard(p.dir, 'production', { alerts: `true ;; ${'x'.repeat(301)}`, by: 'Ana' }), /300/);
  assert.throws(() => decideStandard(p.dir, 'production', { alerts: 'true ;; ', by: 'Ana' }), LifecycleError);
  assert.throws(() => decideStandard(p.dir, 'production', { alerts: Array(7).fill('true').join(' ;; '), by: 'Ana' }), /six/);
  assert.throws(() => decideStandard(p.dir, 'production', { deploy: 'true ;; true', by: 'Ana' }), /one command/);
});

const details = (over = {}) => ({ status: 'success', data: { id: issueId, type: 'issue', attributes: { error_type: 'TypeError', error_message: 'x is undefined', service: 'shop', state: 'OPEN', first_seen: Date.parse(SINCE), last_seen: Date.parse('2026-12-31T11:55:00Z'), first_seen_version: 'v1', last_seen_version: 'v1', ...over } }, metadata: {} });

test('datadog: the search says only how many, so each error is asked for what it is and its version', (t) => {
  const p = project(t, { errors: './ops/pup --read-only error-tracking issues search --persona ALL --from 7d --limit 100 --org shop' });
  p.git('tag', 'v1');
  p.put('search.json', ddSearch(issueId));
  p.put(`issue-${issueId}.json`, details());
  const [e] = p.look().entries;
  assert.deepEqual([e.title, e.first_seen, e.since, e.state], ['TypeError: x is undefined', SINCE, p.git('rev-parse', 'v1'), 'new']);
  p.put(`issue-${issueId}.json`, details({ regression: { resolved_at: SINCE, regressed_at: SINCE, regressed_at_version: 'v1' } }));
  assert.equal(p.look().entries[0].state, 'back');
  for (const state of ['RESOLVED', 'IGNORED', 'EXCLUDED']) {
    p.put(`issue-${issueId}.json`, details({ state }));
    assert.equal(p.look().entries[0].state, 'known', state);
  }
  p.put(`issue-${issueId}.json`, { oops: 1 });
  const found = p.look();
  assert.match(found.blind.join('\n'), /1 error of Datadog/);
  assert.match(renderIncidents(found), /NEW/);
});

test('datadog: seen in two versions, there may be others between them, so it is not called fixed by its versions', (t) => {
  const p = project(t, { errors: './ops/pup --read-only error-tracking issues search --persona ALL --from 7d --limit 100' });
  p.put('search.json', ddSearch(issueId));
  p.put(`issue-${issueId}.json`, details({ last_seen_version: 'v2' }));
  assert.equal(p.look().entries[0].versions_cut, true);
  p.put(`issue-${issueId}.json`, details());
  assert.equal(p.look().entries[0].versions_cut, undefined);
});

test('nothing printed through a pipe is not an empty list: the pipe hides that the tool failed', () => {
  assert.throws(() => read('', `${DD} | jq .`), LifecycleError);
});

test('a command with a pipe is not used to ask the tool for more', (t) => {
  const p = project(t, { errors: './ops/pup --read-only error-tracking issues search --persona ALL --from 7d --limit 100 | cat' });
  p.put('search.json', ddSearch(issueId));
  p.put(`issue-${issueId}.json`, details());
  assert.equal(p.look().entries[0].title, null);
  assert.doesNotMatch(readFileSync(join(p.dir, 'calls.log'), 'utf8'), /issues get/);
});

test('grafana: no rule in the state that was asked for does not mean that there is none', () => {
  const { blind } = read([], 'gcx alert rules list --limit 0 --state firing -o json');
  assert.match(blind.join('\n'), /--state/);
  assert.doesNotMatch(blind.join('\n'), /no alert rule/);
});

test('several tools: the same ref from two of them is told, and shown once', (t) => {
  const p = project(t, { alerts: 'cat a.json ;; cat b.json' });
  p.put('a.json', cw(alarm()));
  p.put('b.json', cw(alarm()));
  const found = p.look();
  assert.equal(found.entries.length, 1);
  assert.match(found.blind.join('\n'), /same ref/);
});

test('prometheus: the value of an alert is written so that a person can read it', () => {
  const at = (value) => read(prom(promRule({ alerts: [{ labels: {}, state: 'firing', activeAt: SINCE, value }] }))).list[0].value;
  assert.deepEqual(['5.454545454545454e-02', '3e+00', '1234567.8', '1e-09', '+Inf'].map(at), ['0.0545', '3', '1234568', '1e-9', '+Inf']);
});
