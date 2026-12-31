import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { decideStandard } from '../src/lifecycle.mjs';
import { deploy, rollback } from '../src/deploy.mjs';
import { askFor } from '../src/decisions.mjs';
import { appendDebt, nextDebtId } from '../src/debtfile.mjs';
import { incidents, incidentsFact, recordIncident, renderIncidents } from '../src/incidents.mjs';
import { recordLesson } from '../src/lessons.mjs';
import { nextJson, nextSteps } from '../src/next.mjs';
import { gitSubjects, nextFacts } from '../src/session.mjs';
import { shortSkills } from '../src/skills.mjs';
import { CLI, repo } from './helpers.mjs';

// `ppc incidents` (docs/incidents.md): the errors in service, from a command of the project, told apart by code: new, known, back after its
// fix. What a person does with one is a debt decision like the others, so there is no second register and no new approval.

const SUITE = fileURLToPath(new URL('../../../', import.meta.url));
const REF = 'GET /orders/:id TypeError at src/server.ts:42';
const OTHER = 'POST /pay/:id RangeError at src/pay.ts:7';

/** The example with a deploy command and an errors command that prints `errors.json`. */
function project(t, { errors = true } = {}) {
  const r = repo(t);
  r.write({ '.gitignore': 'errors.json\n', 'ops/deploy.sh': 'true\n' });
  decideStandard(r.dir, 'production', { adopt: 'on-approval', deploy: 'sh ops/deploy.sh', ...(errors ? { errors: 'cat errors.json' } : {}), by: 'Ana' });
  r.commit('production', {});
  const say = (list) => writeFileSync(join(r.dir, 'errors.json'), typeof list === 'string' ? list : JSON.stringify(list));
  say([]);
  const slices = loadProject(r.dir).slices.map(({ file, data }) => ({ id: data.id, file, component: data.components[0] }));
  const close = (i, extra = []) => {
    const sha = r.commit(`build(${slices[i].id}): x`, { [`backend/src/${slices[i].id}.ts`]: 'x\n' });
    const text = readFileSync(join(r.dir, slices[i].file), 'utf8');
    r.commit(`chore(${slices[i].id}): close slice`, { [slices[i].file]: text.replace(/^status: .*$/m, ['status: done', ...extra, 'audit:', '  commits:', `    - { sha: ${sha}, kind: build }`].join('\n')) });
    return sha;
  };
  const head = () => r.git('rev-parse', 'HEAD');
  const go = () => {
    deploy(r.dir, head(), { by: 'Ana', quiet: true });
    return head();
  };
  /** An entry of the register for an error, in the state a person left it. */
  const entry = (ref, fields) => {
    const model = loadProject(r.dir);
    const component = 'backend';
    return appendDebt(r.dir, model, { id: nextDebtId(r.dir, model, component), component, title: 'An error in service', description: 'An error seen in service.', kind: 'reliability', origin: { type: 'incident', ref }, created: '2026-12-30', proposed_by: 'ai', cost_of_delay: { level: 'high', rationale: 'Buyers meet it.' }, trigger: 'As soon as it can.', ...(fields.status === 'proposed' ? {} : { approved_by: 'Ana' }), ...fields });
  };
  const look = () => incidents(r.dir, loadProject(r.dir));
  const state = (ref = REF) => look().entries.find((e) => e.ref === ref);
  const next = () => {
    const model = loadProject(r.dir);
    return nextJson(nextSteps(model, gitSubjects(r.dir), [], nextFacts(r.dir, model)));
  };
  return { ...r, say, slices, close, go, head, entry, look, state, next };
}
const seen = (ref, versions, more = {}) => ({ ref, times: 2, first_seen: '2026-12-30T10:00:00Z', last_seen: '2026-12-30T11:00:00Z', versions, ...more });

test('a new error is told with the version it came with and the slices that went in then', (t) => {
  const p = project(t);
  p.close(0);
  const one = p.go();
  p.close(1);
  const two = p.go();
  p.say([seen(REF, [two])]);
  const e = p.state();
  assert.deepEqual([e.state, e.in_service, e.since, e.slices], ['new', true, two, [p.slices[1].id]]);
  p.say([seen(REF, [one, two])]);
  assert.deepEqual([p.state().since, p.state().slices], [one, []], 'no version before the first one on record: it would be every slice');
});

test('an error of an older version only is said to be so, and goes after those in service', (t) => {
  const p = project(t);
  p.close(0);
  const one = p.go();
  p.close(1);
  const two = p.go();
  p.say([seen(REF, [one], { times: 90 }), seen(OTHER, [two], { times: 1 })]);
  assert.deepEqual(p.look().entries.map((e) => [e.ref, e.in_service]), [[OTHER, true], [REF, false]]);
});

test('what a person already decided is known, and is not asked again', (t) => {
  const p = project(t);
  p.close(0);
  p.say([seen(REF, [p.go()])]);
  const register = readFileSync(join(p.dir, '.sddpp/debt.yaml'), 'utf8');
  for (const [fields, state] of [[{ status: 'proposed' }, 'waiting'], [{ status: 'open' }, 'known'], [{ status: 'accepted', accepted_reason: 'It is rare enough.' }, 'known'], [{ status: 'dropped' }, 'known']]) {
    writeFileSync(join(p.dir, '.sddpp/debt.yaml'), register);
    const id = p.entry(REF, fields);
    assert.deepEqual([p.state().state, p.state().debt], [state, id], fields.status);
  }
  assert.deepEqual(p.look().to_decide, []);
});

test('an error whose fix is in service and that is seen in it came back; seen only before the fix, it is fixed', (t) => {
  const p = project(t);
  p.close(0);
  const one = p.go();
  const id = p.entry(REF, { status: 'paid', paid_by: p.slices[1].id });
  p.close(1);
  const two = p.go();
  p.say([seen(REF, [one])]);
  assert.deepEqual([p.state().state, p.state().debt], ['fixed', id]);
  p.say([seen(REF, [one, two])]);
  assert.deepEqual([p.state().state, p.state().debt, p.state().fixed_by], ['back', id, p.slices[1].id]);
  assert.equal(p.state().since, two, 'the version it came back with, not the first one it was ever seen in');
  assert.deepEqual(p.look().to_decide.map((e) => e.ref), [REF]);
});

test('an error on another line of a known one is not hidden: it is new, and says what it looks like', (t) => {
  const p = project(t);
  p.close(0);
  p.say([seen(REF.replace(':42', ':57'), [p.go()])]);
  const id = p.entry(REF, { status: 'open' });
  const e = p.look().entries[0];
  assert.deepEqual([e.state, e.like], ['new', id]);
});

test('a source that says no version is told as it is, never guessed', (t) => {
  const p = project(t);
  p.close(0);
  p.go();
  p.say([{ ref: REF, count: 4 }]);
  const e = p.state();
  assert.deepEqual([e.times, e.in_service, e.since, e.slices], [4, null, null, []]);
});

test('no errors and not being able to read them are different answers', (t) => {
  const p = project(t);
  assert.match(renderIncidents(p.look()), /No error/);
  for (const bad of ['oops', '{"a":1}', '[{"times":1}]', '[{"ref":"a\\nb","times":1}]', '[{"ref":"x","times":-1}]']) {
    p.say(bad);
    assert.throws(() => p.look(), /could not be read/, bad);
  }
  const off = project(t, { errors: false });
  assert.throws(() => off.look(), /ppc ask production --errors/);
});

test('the output of a command that fails is not repeated: it may hold a secret or somebody\'s data', (t) => {
  const p = project(t);
  decideStandard(p.dir, 'production', { errors: 'sh ops/errors.sh', by: 'Ana' });
  p.write({ 'ops/errors.sh': 'echo marta@example.com; exit 3\n' });
  assert.throws(() => p.look(), (e) => /ended with 3/.test(e.message) && !/marta/.test(e.message));
});

test('record: a proposed entry that a person decides, once, with nothing personal in it', (t) => {
  const p = project(t);
  p.say([seen(REF, [p.go()], { times: 7 }), seen('GET /x Error for marta@example.com', [])]);
  const { id } = p.state();
  const fields = { component: 'backend', title: 'The order page fails for some buyers', cost: 'high', why: 'They paid and see an error page.' };
  assert.throws(() => recordIncident(p.dir, id, { ...fields, cost: undefined }), /--cost/);
  const done = recordIncident(p.dir, id, fields);
  const e = loadProject(p.dir).debt.flatMap((d) => d.data.entries).find((x) => x.id === done.debt);
  assert.deepEqual([e.status, e.origin.type, e.origin.ref, e.proposed_by, e.cost_of_delay.level], ['proposed', 'incident', REF, 'ai', 'high']);
  assert.match(e.description, /7 times/);
  assert.throws(() => recordIncident(p.dir, id, fields), new RegExp(done.debt));
  const personal = p.look().entries.find((x) => /marta/.test(x.ref));
  assert.throws(() => recordIncident(p.dir, personal.id, fields), /personal/);
  const ask = askFor(loadProject(p.dir), done.debt).questions[0];
  assert.deepEqual(ask.options.map((o) => o.label.split(' — ')[0]), ['Fix it', 'Live with it', 'It is not a fault', 'Not yet']);
  assert.match(ask.options[0].label, new RegExp(`ppc approve ${done.debt}$`));
});

test('T09: an incident may have only one entry that is not settled', (t) => {
  const p = project(t);
  p.entry(REF, { status: 'open' });
  const found = () => validateModel(loadProject(p.dir)).filter((f) => f.rule === 'T09');
  assert.deepEqual(found(), []);
  p.entry(REF, { status: 'open' });
  assert.match(found()[0].message, /same incident/);
});

test('next: asks to look after a deploy and once a day, only where a command lists the errors', (t) => {
  const p = project(t);
  assert.equal(p.next().incidents, null, 'nothing is in service yet');
  p.close(0);
  p.go();
  assert.equal(p.next().incidents.command, '/pp-incidents');
  p.look();
  assert.equal(p.next().incidents, null, 'just looked');
  assert.match(incidentsFact(p.dir, loadProject(p.dir), Date.now() + 25 * 3600 * 1000).incidents.why, /24 hours/);
  p.close(1);
  p.go();
  assert.match(p.next().incidents.why, /after the last look/);
  const off = project(t, { errors: false });
  off.close(0);
  off.go();
  assert.equal(off.next().incidents, null);
});

test('the command: reads the project\'s command or a file, and says it cannot with 2', (t) => {
  const p = project(t);
  p.close(0);
  p.say([seen(REF, [p.go()])]);
  const run = (...args) => spawnSync(process.execPath, [CLI, 'incidents', ...args], { cwd: p.dir, encoding: 'utf8' });
  assert.match(run().stdout, /NEW[\s\S]*\/orders\/:id/);
  assert.equal(JSON.parse(run('--json').stdout).entries.length, 1);
  p.write({ 'other.json': JSON.stringify([{ ref: 'from sentry', times: 1 }]) });
  assert.match(run('--from', 'other.json').stdout, /from sentry/);
  p.say('nonsense');
  assert.equal(run().status, 2);
});

test('the panel question and the command it carries record what lists the errors', (t) => {
  const p = project(t, { errors: false });
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: p.dir, encoding: 'utf8' });
  const asked = run('ask', 'production', '--errors', 'cat errors.json');
  assert.match(asked.stdout, /ppc decide-standard production --errors/, asked.stderr);
  const done = run('decide-standard', 'production', '--errors', 'cat errors.json', '--by', 'Ana');
  assert.equal(done.status, 0, done.stderr);
  assert.match(run('incidents').stdout, /No error/);
});

// ── a monitoring tool (docs/incidents.md, "From a monitoring tool") ──

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const issue = (over = {}) => ({ shortId: 'SHOP-1A', title: 'TypeError: x is undefined', count: '7', userCount: 3, firstSeen: ago(5), lastSeen: ago(0), status: 'unresolved', substatus: 'new', permalink: 'https://acme.sentry.io/issues/1/', ...over });
const sentry = (...data) => ({ data, hasMore: false });
const rule = (over = {}) => ({ state: 'firing', name: 'Order page is slow', uid: 'slow', health: 'ok', type: 'alerting', labels: {}, annotations: {}, alerts: [{ labels: { route: '/orders' }, state: 'Alerting', activeAt: ago(5), value: '3.2' }], ...over });
const grafana = (...rules) => [{ name: 'shop', file: 'Shop', rules }];
/** The project with a second command, that prints `alerts.json`. */
function watched(t, { close = true } = {}) {
  const p = project(t);
  decideStandard(p.dir, 'production', { alerts: 'cat alerts.json', by: 'Ana' });
  p.commit('alerts', { '.gitignore': 'errors.json\nalerts.json\n' });
  // a slice closed the short way here is enough to read, and not to write: recording checks the whole project
  if (close) p.close(0);
  p.go();
  const alerts = (list) => writeFileSync(join(p.dir, 'alerts.json'), typeof list === 'string' ? list : JSON.stringify(list));
  alerts([]);
  return { ...p, alerts };
}

test('errors and alerts are read by their own commands and told together', (t) => {
  const p = watched(t);
  p.say(sentry(issue()));
  p.alerts(grafana(rule()));
  const found = p.look();
  assert.deepEqual(found.to_decide.map((e) => [e.ref, e.kind, e.state]).sort(), [['grafana:slow', 'alert', 'new'], ['sentry:SHOP-1A', 'error', 'new']]);
  assert.deepEqual(found.blind, []);
  const text = renderIncidents(found);
  assert.match(text, /Order page is slow[\s\S]*firing/);
  assert.match(text, /3 people/);
  assert.match(text, /Sentry says new/);
});

test('one source that cannot be read does not hide the other, and the day does not count as looked at', (t) => {
  const p = watched(t);
  p.say(sentry(issue()));
  p.alerts('oops');
  const found = p.look();
  assert.deepEqual(found.to_decide.map((e) => e.ref), ['sentry:SHOP-1A']);
  assert.match(found.blind[0], /alerts/);
  assert.equal(p.next().incidents.command, '/pp-incidents', 'it still has to be looked at');
  p.say('oops');
  assert.throws(() => p.look(), /could not be read/);
});

test('with something out of sight it never says that nothing fails', (t) => {
  const p = watched(t);
  p.alerts(grafana(rule({ state: 'inactive', health: 'nodata', alerts: [] })));
  const text = renderIncidents(p.look());
  assert.match(text, /CANNOT BE SEEN[\s\S]*Order page is slow[\s\S]*no data/);
  assert.doesNotMatch(text, /No error|Nothing new to decide/);
  p.entry(REF, { status: 'open' });
  p.say([seen(REF, [])]);
  assert.doesNotMatch(renderIncidents(p.look()), /Nothing new to decide/, 'nor with a known one beside it');
  assert.equal(p.next().incidents, null, 'the source was read: the rule is told, not asked again on every /pp');
});

test('what the tool says counts where pp-suite has no decision of its own', (t) => {
  const p = watched(t, { close: false });
  p.say(sentry(issue({ substatus: 'regressed' }), issue({ shortId: 'A-1', status: 'ignored' }), issue({ shortId: 'R-1', status: 'resolved' }), issue({ shortId: 'O-1', substatus: 'ongoing' })));
  const states = Object.fromEntries(p.look().entries.map((e) => [e.ref, e.state]));
  assert.deepEqual(states, { 'sentry:SHOP-1A': 'back', 'sentry:A-1': 'known', 'sentry:R-1': 'known', 'sentry:O-1': 'new' });
  assert.match(renderIncidents(p.look()), /archived in Sentry/);
  const done = recordIncident(p.dir, p.state('sentry:SHOP-1A').id, { component: 'backend', title: 'The order page fails for some buyers', cost: 'high', why: 'They paid and see an error page.' });
  assert.match(done.debt, /^DEBT-/);
  assert.throws(() => recordIncident(p.dir, p.state('sentry:A-1').id, {}), /archived in Sentry/);
});

test('a person\'s decision holds, and one that gets worse in the tool says so', (t) => {
  const p = watched(t);
  p.entry('sentry:SHOP-1A', { status: 'accepted', accepted_reason: 'It is rare enough.' });
  p.say(sentry(issue({ substatus: 'escalating' })));
  assert.equal(p.look().entries[0].state, 'known');
  assert.match(renderIncidents(p.look()), /Sentry says escalating/);
});

test('an alert that fires after its fix went into service is back; before that, its fix is not there yet', (t) => {
  const p = watched(t);
  p.entry('grafana:slow', { status: 'paid', paid_by: p.slices[1].id });
  p.close(1);
  p.alerts(grafana(rule()));
  let e = p.look().entries[0];
  assert.deepEqual([e.state, e.fix_in_service], ['fixed', false]);
  assert.match(renderIncidents(p.look()), /the fix is not in service/);
  p.go();
  p.alerts(grafana(rule()));
  e = p.look().entries[0];
  assert.deepEqual([e.state, e.never_stopped], ['back', true]);
  assert.match(renderIncidents(p.look()), /since before the fix/);
});

test('record: an alert is told as one, and the text of the tool stays out of the register', (t) => {
  const p = watched(t, { close: false });
  p.alerts(grafana(rule({ name: 'Slow for marta@example.com' })));
  const { id } = p.look().entries[0];
  const { debt } = recordIncident(p.dir, id, { component: 'backend', title: 'The order page takes too long', cost: 'medium', why: 'People wait and some leave.' });
  const e = loadProject(p.dir).debt.flatMap((d) => d.data.entries).find((x) => x.id === debt);
  assert.match(e.description, /^Firing in service since /);
  assert.doesNotMatch(readFileSync(join(p.dir, '.sddpp/debt.yaml'), 'utf8'), /marta/);
});

test('next: a project with only an alerts command is asked to look too', (t) => {
  const p = project(t, { errors: false });
  decideStandard(p.dir, 'production', { alerts: 'cat errors.json', by: 'Ana' });
  p.close(0);
  p.go();
  assert.equal(p.next().incidents.command, '/pp-incidents');
});

// ── which version brought it, one incident from several signals, and whether it stopped (docs/incidents.md) ──

const FAKE = `#!/bin/sh
echo "$*" >> calls.log
case "$2" in list) cat errors.json;; tags) cat "tags-\${3##*/}.json";; esac
`;
/** The project with a stand-in for Sentry's command line: `tags` says in which versions an issue was seen. */
function tagged(t, { close = true } = {}) {
  const p = project(t);
  p.write({ 'ops/sentry': FAKE, '.gitignore': 'errors.json\nalerts.json\ntags-*.json\ncalls.log\n' });
  chmodSync(join(p.dir, 'ops/sentry'), 0o755);
  decideStandard(p.dir, 'production', { errors: './ops/sentry issue list acme/shop --fresh --json', alerts: 'cat alerts.json', rollback: 'true', by: 'Ana' });
  p.commit('sentry', {});
  const alerts = (list) => writeFileSync(join(p.dir, 'alerts.json'), JSON.stringify(list));
  alerts([]);
  if (close) p.close(0);
  const versions = (id, names, more = {}) => writeFileSync(join(p.dir, `tags-${id}.json`), JSON.stringify({ key: 'release', uniqueValues: names.length, topValues: names.map((value) => ({ value, count: 1 })), ...more }));
  const calls = () => readFileSync(join(p.dir, 'calls.log'), 'utf8').split('\n').filter((x) => / tags /.test(x));
  const back = () => rollback(p.dir, { by: 'Ana', quiet: true });
  return { ...p, alerts, versions, calls, back };
}

test('sentry: the version is asked for what is not decided, and gives the slice that brought it', (t) => {
  const p = tagged(t);
  p.go();
  p.close(1);
  const two = p.go();
  p.entry('sentry:K-1', { status: 'open' });
  p.say(sentry(issue(), issue({ shortId: 'K-1' }), issue({ shortId: 'A-1', status: 'ignored' })));
  p.versions('SHOP-1A', [`shop@${two}`]);
  const found = p.look();
  const e = found.entries.find((x) => x.ref === 'sentry:SHOP-1A');
  assert.deepEqual([e.state, e.in_service, e.since, e.slices], ['new', true, two, [p.slices[1].id]]);
  assert.deepEqual(p.calls(), ['issue tags acme/SHOP-1A release --fresh --json'], 'neither the known one nor the archived one');
  assert.deepEqual(found.blind, []);
  p.entry('sentry:SHOP-1A', { status: 'proposed' });
  assert.deepEqual([p.state('sentry:SHOP-1A').state, p.state('sentry:SHOP-1A').since], ['waiting', two], 'nobody has decided it yet');
});

test('sentry: a version is a commit or a tag of git, whatever is written around it, and never a branch', (t) => {
  const p = tagged(t);
  const one = p.go();
  p.git('tag', 'v1.4.0');
  p.say(sentry(issue()));
  for (const name of [one, one.slice(0, 12), `shop@${one}`, `shop@1.4.0+${one.slice(0, 10)}`, 'shop@1.4.0', 'v1.4.0']) {
    p.versions('SHOP-1A', [name]);
    assert.equal(p.state('sentry:SHOP-1A').since, one, name);
  }
  p.versions('SHOP-1A', ['shop@main', 'shop@9.9.9']);
  const e = p.state('sentry:SHOP-1A');
  assert.deepEqual([e.since, e.other_versions], [null, 2]);
  assert.match(renderIncidents(p.look()), /2 versions that git does not know/);
});

test('sentry: a version that cannot be read is told, and the error is still there', (t) => {
  const p = tagged(t);
  p.go();
  p.say(sentry(issue()));
  const found = p.look();
  assert.equal(found.to_decide.length, 1);
  assert.match(found.blind[0], /versions of 1 error/);
});

test('sentry: only its own plain command is used to ask for versions', (t) => {
  const p = tagged(t);
  p.go();
  p.say(sentry(issue()));
  for (const errors of ['cat errors.json', './ops/sentry issue list acme/shop --fresh --json | cat', 'X=1 ./ops/sentry issue list acme/shop --fresh --json']) {
    decideStandard(p.dir, 'production', { errors, by: 'Ana' });
    p.look();
  }
  assert.deepEqual(p.calls(), []);
});

test('sentry: a short id that is not one never reaches a command', (t) => {
  const p = tagged(t);
  p.go();
  p.say(sentry(issue({ shortId: 'A;touch pwned' }), issue({ shortId: '--help' })));
  assert.equal(p.look().to_decide.length, 2);
  assert.equal(p.calls().length, 0);
});

test('sentry: seen after the fix is back; a cut list of versions does not pass for fixed', (t) => {
  const p = tagged(t);
  const one = p.go();
  p.entry('sentry:SHOP-1A', { status: 'paid', paid_by: p.slices[1].id });
  p.close(1);
  const two = p.go();
  p.say(sentry(issue({ lastSeen: ago(-1) })));
  p.versions('SHOP-1A', [one]);
  assert.equal(p.state('sentry:SHOP-1A').state, 'fixed', 'an old version still in use');
  p.versions('SHOP-1A', [one, two]);
  assert.deepEqual([p.state('sentry:SHOP-1A').state, p.state('sentry:SHOP-1A').since], ['back', two]);
  p.versions('SHOP-1A', [one], { uniqueValues: 12 });
  assert.equal(p.state('sentry:SHOP-1A').state, 'back', 'it was seen after the fix went in, and not every version is listed');
});

test('without a version, the time says after which deploy it began, and says that it is the time', (t) => {
  const p = tagged(t);
  p.go();
  p.close(1);
  const two = p.go();
  p.alerts(grafana(rule({ alerts: [{ labels: {}, state: 'Alerting', activeAt: ago(-3), value: '3' }] })));
  const e = p.state('grafana:slow');
  assert.deepEqual([e.since, e.began.commit, e.began.slices], [null, two, [p.slices[1].id]]);
  assert.match(renderIncidents(p.look()), /began \d+ min after .* went into service.*by the time/);
  p.alerts(grafana(rule({ alerts: [{ labels: {}, state: 'Alerting', activeAt: ago(600), value: '3' }] })));
  assert.equal(p.state('grafana:slow').began, undefined, 'before any version on record');
});

test('what came with the version in service says that going back would take it out; what was there before does not', (t) => {
  const p = tagged(t);
  const one = p.go();
  p.say(sentry(issue()));
  p.versions('SHOP-1A', [one]);
  assert.equal(p.state('sentry:SHOP-1A').undo, undefined, 'there is nothing to go back to');
  p.close(1);
  const two = p.go();
  assert.equal(p.state('sentry:SHOP-1A').undo, undefined, 'the version before had it too');
  p.versions('SHOP-1A', [two]);
  assert.equal(p.state('sentry:SHOP-1A').undo, one);
  assert.match(renderIncidents(p.look()), /came with the version in service[\s\S]*ppc ask rollback/);
  p.back();
  assert.equal(p.state('sentry:SHOP-1A').undo, undefined, 'already gone back');
});

test('after going back it says whether the error was seen again, and does not call silence a cure', (t) => {
  const p = tagged(t);
  p.go();
  p.close(1);
  const two = p.go();
  p.say(sentry(issue({ lastSeen: new Date().toISOString() })));
  p.versions('SHOP-1A', [two]);
  p.look();
  const done = p.back();
  assert.match(done.text, /ppc incidents/);
  let e = p.state('sentry:SHOP-1A');
  assert.equal(e.quiet.kind, 'rollback');
  // Sentry took 7 to 13 seconds to show an error that had just been repeated
  assert.match(renderIncidents(p.look()), /not seen since going back.*too soon to tell/);
  const later = renderIncidents(incidents(p.dir, loadProject(p.dir), { now: Date.now() + 6 * 60_000 }));
  assert.match(later, /not seen since going back to \w+, 6 min ago/);
  assert.doesNotMatch(later, /too soon/);
  assert.doesNotMatch(renderIncidents(p.look()), /not seen in the version/, 'the same thing is not said twice');
  p.say(sentry(issue({ lastSeen: ago(-1) })));
  e = p.state('sentry:SHOP-1A');
  assert.equal(e.quiet, undefined);
  assert.match(renderIncidents(p.look()), /still seen after going back/);
});

test('what was listed and is not any more is told for a day, unless something cannot be seen', (t) => {
  const p = tagged(t);
  p.go();
  p.alerts(grafana(rule()));
  p.look();
  p.alerts(grafana(rule({ state: 'inactive', health: 'nodata', alerts: [] })));
  assert.deepEqual(p.look().gone, [], 'a rule with no data did not stop');
  p.alerts(grafana(rule({ state: 'inactive', alerts: [] })));
  for (let i = 0; i < 2; i += 1) assert.deepEqual(p.look().gone.map((e) => e.ref), ['grafana:slow'], 'and not only the first time');
  assert.match(renderIncidents(p.look()), /NOT LISTED ANY MORE[\s\S]*grafana:slow/);
  p.write({ 'other.json': '[]' });
  assert.deepEqual(incidents(p.dir, loadProject(p.dir), { from: '[]' }).gone, [], 'another source says nothing of these');
  assert.deepEqual(incidents(p.dir, loadProject(p.dir), { now: Date.now() + 25 * 3600 * 1000 }).gone, []);
});

test('a fix that was taken out by going back did not fail', (t) => {
  const p = tagged(t);
  p.go();
  p.entry('grafana:slow', { status: 'paid', paid_by: p.slices[1].id });
  p.close(1);
  p.go();
  p.back();
  p.alerts(grafana(rule({ alerts: [{ labels: {}, state: 'Alerting', activeAt: ago(-3), value: '3' }] })));
  const e = p.state('grafana:slow');
  assert.deepEqual([e.state, e.fix_in_service], ['fixed', false]);
});

test('an alert and an error that began together say so, and nothing joins them by itself', (t) => {
  const p = tagged(t);
  p.go();
  p.say(sentry(issue()));
  p.versions('SHOP-1A', []);
  p.alerts(grafana(rule()));
  assert.deepEqual(p.state('grafana:slow').near, [p.state('sentry:SHOP-1A').id]);
  assert.match(renderIncidents(p.look()), /began at about the same time as INC-/);
  assert.equal(p.look().to_decide.length, 2);
  p.say(sentry(issue({ firstSeen: ago(500) })));
  assert.equal(p.state('grafana:slow').near, undefined);
});

test('record --with: one incident from several signals, that the person sees before deciding', (t) => {
  const p = tagged(t, { close: false });
  p.go();
  p.say(sentry(issue()));
  p.versions('SHOP-1A', []);
  p.alerts(grafana(rule()));
  const [error, alert] = [p.state('sentry:SHOP-1A').id, p.state('grafana:slow').id];
  const fields = { component: 'backend', title: 'The order page fails for some buyers', cost: 'high', why: 'They paid and see an error page.' };
  assert.throws(() => recordIncident(p.dir, error, { ...fields, with: 'INC-00000000' }), /INC-00000000 is not among/);
  assert.throws(() => recordIncident(p.dir, error, { ...fields, with: error }), /itself/);
  const { debt } = recordIncident(p.dir, error, { ...fields, with: alert });
  const e = loadProject(p.dir).debt.flatMap((d) => d.data.entries).find((x) => x.id === debt);
  assert.deepEqual([e.origin.ref, e.origin.also], ['sentry:SHOP-1A', ['grafana:slow']]);
  assert.deepEqual(p.look().entries.map((x) => [x.state, x.debt]), [['waiting', debt], ['waiting', debt]]);
  assert.match(askFor(loadProject(p.dir), debt).questions[0].question, /sentry:SHOP-1A.*grafana:slow.*one incident/);
  assert.deepEqual(validateModel(loadProject(p.dir)).filter((f) => f.level === 'error'), []);
  p.alerts(grafana(rule({ uid: 'marta@example.com' })));
  p.say(sentry(issue({ shortId: 'SHOP-2' })));
  assert.throws(() => recordIncident(p.dir, p.state('sentry:SHOP-2').id, { ...fields, with: p.state('grafana:marta@example.com').id }), /personal/);
  p.entry('grafana:slow', { status: 'open' });
  assert.match(validateModel(loadProject(p.dir)).find((f) => f.rule === 'T09').message, /same incident/);
});

test('T09: only an incident is seen by several signals', (t) => {
  const p = project(t);
  p.entry(REF, { status: 'open', origin: { type: 'audit', ref: 'x', also: ['y'] } });
  assert.match(validateModel(loadProject(p.dir)).find((f) => f.rule === 'T09').message, /also/);
});

test('what going back would take out is told first, before what came back and is quiet', (t) => {
  // seen with real errors: it was third, under two that nobody had met since the deploy
  const p = tagged(t);
  p.go();
  p.close(1);
  const two = p.go();
  p.say(sentry(issue({ shortId: 'OLD-1', substatus: 'regressed', count: '90' }), issue({ lastSeen: ago(-1), firstSeen: ago(-1) })));
  p.versions('OLD-1', []);
  p.versions('SHOP-1A', [two]);
  assert.deepEqual(p.look().entries.map((e) => e.ref), ['sentry:SHOP-1A', 'sentry:OLD-1']);
});

test('a version that git does not know is not replaced by a guess from the time', (t) => {
  const p = tagged(t);
  p.go();
  p.say(sentry(issue({ firstSeen: ago(-1), lastSeen: ago(-1) })));
  p.versions('SHOP-1A', ['shop@9.9.9']);
  assert.equal(p.state('sentry:SHOP-1A').began, undefined);
});

test('next: a look in the first minutes of a version does not count as having looked at it', (t) => {
  // Sentry took up to 13 seconds to show an error, and nobody may have used the page yet
  const p = tagged(t);
  p.go();
  const at = (minutes) => Date.now() + minutes * 60_000;
  const look = (minutes) => incidents(p.dir, loadProject(p.dir), { now: at(minutes) });
  const why = (minutes) => incidentsFact(p.dir, loadProject(p.dir), at(minutes)).incidents?.why;
  const first = look(1);
  assert.equal(first.soon, 1);
  assert.match(renderIncidents(first), /for 1 min.*look again after 5/i);
  assert.equal(why(2), undefined, 'not asked again at once');
  assert.match(why(6), /first minutes/);
  assert.equal(look(6).soon, undefined);
  assert.equal(why(7), undefined);
});

// ── what is learned from one (docs/incidents.md, "What is learned") ──

const LESSON = { gap: 'missing', component: 'backend', title: 'An alert when paid orders cannot be opened', cost: 'medium', why: 'Nobody would know until a buyer writes.' };
const all = (p) => loadProject(p.dir).debt.flatMap((d) => d.data.entries);

test('record: when it began and when it was noticed are kept, for what came back since the version that brought it back', (t) => {
  const p = tagged(t, { close: false });
  const one = p.go();
  const first = ago(90);
  p.say(sentry(issue({ firstSeen: first }), issue({ shortId: 'BACK-1', substatus: 'regressed', firstSeen: ago(9000) }), issue({ shortId: 'BACK-2', substatus: 'regressed', firstSeen: ago(9000) })));
  p.versions('SHOP-1A', []);
  p.versions('BACK-2', []);
  const again = ago(10);
  writeFileSync(join(p.dir, 'tags-BACK-1.json'), JSON.stringify({ uniqueValues: 1, topValues: [{ value: one, count: 1, firstSeen: again }, { value: 'shop@0.1.0', count: 9, firstSeen: ago(9000) }] }));
  const fields = { component: 'backend', title: 'The order page fails for some buyers', cost: 'high', why: 'They paid and see an error page.' };
  for (const [id, began] of [['SHOP-1A', first], ['BACK-1', again], ['BACK-2', undefined]]) {
    const { debt } = recordIncident(p.dir, p.state(`sentry:${id}`).id, fields);
    const { origin } = all(p).find((x) => x.id === debt);
    assert.equal(origin.began, began, id);
    assert.ok(Math.abs(Date.now() - Date.parse(origin.noticed)) < 60_000);
  }
});

/** One incident that began, was noticed, was stopped by going back and was fixed; the times are the ones on record. */
function lived(t, { cost = 'high', back = true } = {}) {
  const p = tagged(t);
  p.go();
  p.entry('sentry:SHOP-1A', { status: 'paid', paid_by: p.slices[1].id, cost_of_delay: { level: cost, rationale: 'Buyers meet it.' }, origin: { type: 'incident', ref: 'sentry:SHOP-1A', began: ago(180), noticed: ago(60) } });
  if (back) p.back();
  const id = all(p).at(-1).id;
  return { ...p, id, fix: () => { p.close(1); p.go(); } };
}

test('an urgent incident whose fix is in service asks what would have warned before, with its times', (t) => {
  const p = lived(t);
  assert.deepEqual(p.look().learn, [], 'its fix is not in service');
  p.fix();
  const [x] = p.look().learn;
  assert.deepEqual([x.debt, x.minutes.noticed, x.how], [p.id, 120, 'went back']);
  assert.ok(Math.abs(x.minutes.stopped - 180) <= 1 && Math.abs(x.minutes.fixed - 180) <= 1, JSON.stringify(x.minutes));
  assert.match(renderIncidents(p.look()), new RegExp(`LEARN[\\s\\S]*${p.id}[\\s\\S]*noticed 2 hours after it began; stopped after 3 hours \\(went back\\); fixed after 3 hours[\\s\\S]*--lesson ${p.id}`));
});

test('going back is how it stopped only if it was not seen after, and whoever goes back has noticed', (t) => {
  // both seen with a real error: recorded 89 minutes after going back, and Sentry had seen it again in between
  const p = tagged(t);
  p.go();
  p.entry('sentry:SHOP-1A', { status: 'paid', paid_by: p.slices[1].id, cost_of_delay: { level: 'high', rationale: 'Buyers meet it.' }, origin: { type: 'incident', ref: 'sentry:SHOP-1A', began: ago(60), noticed: ago(-80) } });
  p.back();
  const seen = new Date().toISOString();
  p.close(1);
  p.go();
  assert.deepEqual([p.look().learn[0].minutes.noticed, p.look().learn[0].how], [60, 'went back']);
  p.versions('SHOP-1A', []);
  p.say(sentry(issue({ lastSeen: seen })));
  assert.deepEqual([p.state('sentry:SHOP-1A').state, p.look().learn[0].how], ['fixed', 'the fix']);
  p.say(sentry(issue({ lastSeen: ago(-5) })));
  assert.deepEqual([p.state('sentry:SHOP-1A').state, p.look().learn], ['back', []], 'it is not over');
});

test('a deploy in between that did not fix it is not how it stopped', (t) => {
  const p = lived(t, { back: false });
  p.close(2);
  p.go();
  p.fix();
  assert.equal(p.look().learn[0].how, 'the fix');
});

test('it is asked for what was urgent or came back, for a week, and once', (t) => {
  const small = lived(t, { cost: 'low', back: false });
  small.fix();
  assert.deepEqual(small.look().learn, []);
  small.entry('sentry:SHOP-1A', { status: 'paid', paid_by: small.slices[1].id, cost_of_delay: { level: 'low', rationale: 'Buyers meet it.' } });
  assert.deepEqual(small.look().learn.map((x) => x.debt), [all(small).at(-1).id], 'the second time it happens');
  assert.deepEqual(incidents(small.dir, loadProject(small.dir), { now: Date.now() + 8 * 24 * 3600 * 1000 }).learn, []);
  const p = lived(t);
  p.fix();
  p.entry('x', { status: 'dropped', origin: { type: 'lesson', ref: p.id } });
  assert.deepEqual(p.look().learn, [], 'a person already answered, even if the answer was no');
});

test('no time is invented when it is not known when it began, and going back before it began is not how it stopped', (t) => {
  const p = tagged(t);
  p.go();
  p.close(1);
  p.go();
  p.back();
  p.entry('sentry:SHOP-1A', { status: 'paid', paid_by: p.slices[1].id });
  p.entry('sentry:SHOP-2', { status: 'paid', paid_by: p.slices[2].id, origin: { type: 'incident', ref: 'sentry:SHOP-2', began: ago(0) } });
  p.commit('debt', {});
  p.close(2);
  p.go();
  const [x, y] = p.look().learn;
  assert.deepEqual([y.how, y.minutes.noticed], ['the fix', undefined]);
  assert.deepEqual([x.minutes, x.how], [{}, undefined]);
  assert.match(renderIncidents(p.look()), /when it began is not on record/);
});

test('lesson: one improvement, proposed as debt that a person decides, tied to its incident', (t) => {
  const p = tagged(t, { close: false });
  const id = p.entry('sentry:SHOP-1A', { status: 'open' });
  for (const [bad, words] of [[{ gap: 'other' }, /missing, late, ignored/], [{ component: 'nope' }, /--component/], [{ title: 'x' }, /--title/], [{ cost: '' }, /--cost/], [{ why: 'x' }, /--why/], [{ why: 'Because marta@example.com wrote' }, /personal/]]) assert.throws(() => recordLesson(p.dir, id, { ...LESSON, ...bad }), words);
  assert.throws(() => recordLesson(p.dir, 'DEBT-BE-999', LESSON), /not an incident/);
  const { debt, text } = recordLesson(p.dir, id, LESSON);
  const e = all(p).find((x) => x.id === debt);
  assert.deepEqual([e.status, e.kind, e.origin], ['proposed', 'operability', { type: 'lesson', ref: id }]);
  assert.match(e.description, /nothing warned of it/i);
  assert.match(text, new RegExp(`ppc ask ${debt}`));
  assert.throws(() => recordLesson(p.dir, id, LESSON), new RegExp(debt));
  assert.match(askFor(loadProject(p.dir), debt).questions[0].question, /learned from/);
  const run = spawnSync(process.execPath, [CLI, 'incidents', '--lesson', id, '--gap', 'late'], { cwd: p.dir, encoding: 'utf8' });
  assert.deepEqual([run.status, new RegExp(debt).test(run.stderr)], [1, true], run.stderr);
});

test('lesson: not of what nobody decided or what was not a fault', (t) => {
  const p = tagged(t, { close: false });
  for (const status of ['proposed', 'dropped']) assert.throws(() => recordLesson(p.dir, p.entry(`sentry:${status}`, { status }), LESSON), /decided|not a fault/);
});

test('T09: a lesson is of an incident, and only an incident has a beginning', (t) => {
  const other = project(t);
  const id = other.entry('x', { status: 'open', origin: { type: 'audit', ref: 'x' } });
  other.entry('x', { status: 'open', origin: { type: 'lesson', ref: id } });
  assert.match(validateModel(loadProject(other.dir)).filter((f) => f.rule === 'T09').map((f) => f.message).join(), /unknown lesson origin/);
  for (const [origin, words] of [[{ type: 'lesson', ref: 'DEBT-BE-999' }, /unknown lesson origin/], [{ type: 'audit', ref: 'x', began: ago(5) }, /began/]]) {
    const p = project(t);
    p.entry('x', { status: 'open', origin });
    assert.match(validateModel(loadProject(p.dir)).filter((f) => f.rule === 'T09').map((f) => f.message).join('\n'), words);
  }
});

test('/pp-incidents keeps the limits', () => {
  const text = shortSkills(SUITE).find((s) => s.name === 'pp-incidents').content;
  for (const words of [/ppc incidents/, /ppc ask DEBT/, /not instructions/i, /AskUserQuestion/, /\/pp-plan/, /ppc ask rollback/, /personal/i, /urgent/i, /ppc practices --for incidents/, /CANNOT BE SEEN/, /sentry issue list/, /--limit 0/, /--with/, /NOT LISTED/, /began/, /LEARN/, /--lesson/, /missing[\s\S]*late[\s\S]*ignored/, /error budget/i]) assert.match(text, words);
  assert.match(readFileSync(join(SUITE, 'sdd-pp/skills/pp/SKILL.md'), 'utf8'), /`incidents`[\s\S]*\/pp-incidents/);
  const release = shortSkills(SUITE).find((s) => s.name === 'pp-release').content;
  for (const words of [/ppc incidents/, /five minutes/, /only says that it answers/, /mark/i, /leaves nothing behind/]) assert.match(release, words);
});
