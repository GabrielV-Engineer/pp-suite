import test from 'node:test';
import assert from 'node:assert/strict';
import { readSignals } from '../src/signals.mjs';

// What each tool's official command line prints, turned into one list (docs/incidents.md). The shapes were read in the source of
// getsentry/sentry-mcp and grafana/gcx on 2026-12-30; every value here is invented.

const NOW = '2026-12-30T12:00:00.000Z';
const read = (value, more = {}) => readSignals(typeof value === 'string' ? value : JSON.stringify(value), { now: Date.parse(NOW), ...more });

const issue = (over = {}) => ({ id: '1', shortId: 'SHOP-1A', title: 'TypeError: x is undefined', culprit: 'GET /orders/:id', count: '7', userCount: 3, firstSeen: '2026-12-30T10:00:00Z', lastSeen: '2026-12-30T11:00:00Z', level: 'error', status: 'unresolved', substatus: 'regressed', priority: 'high', permalink: 'https://acme.sentry.io/issues/1/', ...over });
const sentry = (data, more = {}) => ({ data, hasMore: false, hasPrev: false, ...more });

const rule = (over = {}) => ({ state: 'firing', name: 'Order page is slow', uid: 'slow-orders', folderUid: 'shop', health: 'ok', type: 'alerting', query: 'q > 2', isPaused: false, labels: { severity: 'critical' }, annotations: { runbook_url: 'https://example.com/run', dashboard_url: 'https://example.com/d/1' }, alerts: [{ labels: { alertname: 'Order page is slow', route: '/orders' }, state: 'Alerting', activeAt: '2026-12-30T11:30:00Z', value: '3.2' }], ...over });
const grafana = (...rules) => [{ name: 'shop', file: 'Shop', folderUid: 'shop', rules, interval: 60 }];

test('sentry: an issue keeps its short id, its count, its people and what Sentry says of it', () => {
  const { list, blind } = read(sentry([issue()]));
  assert.deepEqual(blind, []);
  const [e] = list;
  assert.deepEqual([e.ref, e.kind, e.source, e.source_state, e.times, e.users, e.url], ['sentry:SHOP-1A', 'error', 'Sentry', 'regressed', 7, 3, 'https://acme.sentry.io/issues/1/']);
  assert.equal(e.first_seen, '2026-12-30T10:00:00.000Z');
  assert.match(e.title, /TypeError/);
});

test('sentry: resolved and archived are what they are, whatever the substatus', () => {
  const states = read(sentry([issue({ status: 'resolved', substatus: null }), issue({ shortId: 'SHOP-2', status: 'ignored', substatus: 'archived_until_escalating' }), issue({ shortId: 'SHOP-3', substatus: null })])).list.map((e) => e.source_state);
  assert.deepEqual(states, ['resolved', 'archived', null]);
});

test('sentry: a list that is cut or lacks a project says so', () => {
  assert.match(read(sentry([issue()], { hasMore: true })).blind[0], /more/);
  assert.match(read(sentry([], { errors: [{ project: 'acme/pay', status: 403, message: 'secret detail' }] })).blind[0], /1 project/);
  assert.doesNotMatch(read(sentry([], { errors: [{ project: 'acme/pay', message: 'secret detail' }] })).blind[0], /secret detail/);
  assert.deepEqual(read(sentry([])), { list: [], blind: [] });
});

test('sentry: a command that may answer from a saved copy says so', () => {
  // seen with sentry 4.9.0: without --fresh, a new error did not show, and the list looked complete
  const list = 'sentry issue list acme/shop --query is:unresolved --limit 100 --json';
  for (const data of [[], [issue()]]) assert.match(read(sentry(data), { command: list }).blind[0], /--fresh/);
  for (const command of [`${list} --fresh`, 'sentry issue list -f --json', 'npm run errors']) assert.deepEqual(read(sentry([issue()]), { command }).blind, [], command);
});

test('sentry: a list without the fields it needs is refused, and says which', () => {
  assert.throws(() => read(sentry([issue({ count: undefined })])), /shortId.*count/);
});

test('grafana: a firing rule is one signal, however many series fire', () => {
  const two = rule({ alerts: [...rule().alerts, { labels: { alertname: 'Order page is slow', route: '/pay' }, state: 'Alerting', activeAt: '2026-12-30T11:00:00Z', value: '9' }, { labels: { route: '/ok' }, state: 'Normal', activeAt: '0001-01-01T00:00:00Z' }] });
  const { list, blind } = read(grafana(two));
  assert.deepEqual(blind, []);
  assert.equal(list.length, 1);
  const [e] = list;
  assert.deepEqual([e.ref, e.kind, e.source, e.source_state, e.series, e.severity, e.runbook], ['grafana:slow-orders', 'alert', 'Grafana', 'firing', 2, 'critical', 'https://example.com/run']);
  assert.deepEqual([e.first_seen, e.last_seen, e.times], ['2026-12-30T11:00:00.000Z', NOW, null]);
});

test('grafana: quiet and recording rules are not signals; a pending one is not yet', () => {
  assert.deepEqual(read(grafana(rule({ state: 'inactive', alerts: [] }), rule({ uid: 'r', type: 'recording', state: '' }), rule({ uid: 'p', state: 'pending' }))), { list: [], blind: [] });
});

test('grafana: a rule with no data, an error or a pause is something nobody sees, never a quiet rule', () => {
  for (const [over, words] of [[{ state: 'inactive', health: 'nodata' }, /no data/], [{ state: 'inactive', health: 'error' }, /could not be evaluated/], [{ state: 'inactive', isPaused: true }, /paused/], [{ state: 'odd' }, /not known/]]) {
    const { list, blind } = read(grafana(rule({ alerts: [], ...over })));
    assert.deepEqual(list, [], JSON.stringify(over));
    assert.match(blind[0], words);
    assert.match(blind[0], /Order page is slow/);
  }
  const noData = read(grafana(rule({ health: 'nodata', alerts: [{ labels: { alertname: 'DatasourceNoData' }, state: 'Alerting (NoData)' }] })));
  assert.deepEqual([noData.list.length, noData.blind.length], [0, 1], 'an alert because of no data does not say that the page is slow');
  const both = read(grafana(rule({ health: 'nodata', alerts: [...rule().alerts, { labels: {}, state: 'Alerting (NoData)' }] })));
  assert.deepEqual([both.list.length, both.list[0].series, both.blind.length], [1, 1, 1], 'one series fires and another has no data');
});

test('grafana: a rule told to alert when there is no data is a signal that says so', () => {
  // as Grafana 13.4.1 answered: the health of such a rule is "ok"
  const { list, blind } = read(grafana(rule({ health: 'ok', alerts: [{ labels: { alertname: 'Order page is slow', ref_id: 'A' }, state: 'Alerting (NoData)', activeAt: '2026-12-30T11:30:00Z', value: '' }] })));
  assert.deepEqual([list.length, list[0].value, list[0].first_seen, blind], [1, 'no data', '2026-12-30T11:30:00.000Z', []]);
});

test('grafana: fifty groups is where gcx cuts without saying it', () => {
  const groups = Array.from({ length: 50 }, (_, i) => ({ name: `g${i}`, rules: [rule({ uid: `u${i}`, state: 'inactive', alerts: [] })] }));
  assert.match(read(groups, { command: 'gcx alert rules list -o json' }).blind[0], /--limit 0/);
  assert.deepEqual(read(groups, { command: 'gcx alert rules list --limit 0 -o json' }).blind, []);
  assert.deepEqual(read(groups.slice(1)).blind, []);
});

test('grafana: a list asked only for firing rules cannot show the ones with no data', () => {
  assert.match(read(grafana(rule()), { command: 'gcx alert rules list --state firing --limit 0 -o json' }).blind[0], /--state/);
  assert.match(read([], { command: 'gcx alert rules list --state firing --limit 0 -o json' }).blind[0], /--state/);
});

test('any other source: the same list, with what kind it is and what the source says of it', () => {
  const { list } = read([{ ref: 'a', times: 2 }, { ref: 'b', kind: 'alert', state: 'firing', users: 4, title: 'Slow' }]);
  assert.deepEqual(list.map((e) => [e.ref, e.kind, e.source_state, e.times, e.users]), [['a', 'error', null, 2, null], ['b', 'alert', 'firing', null, 4]]);
  for (const bad of [[{ ref: 'a' }], [{ ref: 'a', kind: 'alert', state: 'whatever' }], [{ ref: 'a', kind: 'odd', times: 1 }], [{ ref: 'a', times: 1, users: -1 }], [{ ref: 'a', times: 1 }, { ref: 'a', times: 1 }]]) assert.throws(() => read(bad), /could not be read/, JSON.stringify(bad));
});

test('a list copied by an agent says how many there were, so a lost one is noticed', () => {
  assert.deepEqual(read({ signals: [{ ref: 'a', times: 1 }], total: 1 }).blind, []);
  assert.match(read({ signals: [{ ref: 'a', times: 1 }], total: 3 }).blind[0], /3.*1/);
  assert.match(read({ signals: [], blind: ['the payments project answered 403'] }).blind[0], /payments/);
});

test('what cannot be read is refused without repeating it', () => {
  for (const bad of ['marta@example.com', '{"a":1}', '[{"times":1}]', 'null', '[null]']) assert.throws(() => read(bad), (e) => /could not be read/.test(e.message) && !/marta/.test(e.message), bad);
});
