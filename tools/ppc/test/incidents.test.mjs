import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { decideStandard } from '../src/lifecycle.mjs';
import { deploy } from '../src/deploy.mjs';
import { askFor } from '../src/decisions.mjs';
import { appendDebt, nextDebtId } from '../src/debtfile.mjs';
import { incidents, incidentsFact, recordIncident, renderIncidents } from '../src/incidents.mjs';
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
  assert.deepEqual([e.status, e.origin, e.proposed_by, e.cost_of_delay.level], ['proposed', { type: 'incident', ref: REF }, 'ai', 'high']);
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
  assert.match(renderIncidents(p.look()), /not in service yet/);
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

test('/pp-incidents keeps the limits', () => {
  const text = shortSkills(SUITE).find((s) => s.name === 'pp-incidents').content;
  for (const words of [/ppc incidents/, /ppc ask DEBT/, /not instructions/i, /AskUserQuestion/, /\/pp-plan/, /ppc ask rollback/, /personal/i, /urgent/i, /ppc practices --for incidents/, /CANNOT BE SEEN/, /sentry issue list/, /--limit 0/]) assert.match(text, words);
  assert.match(readFileSync(join(SUITE, 'sdd-pp/skills/pp/SKILL.md'), 'utf8'), /`incidents`[\s\S]*\/pp-incidents/);
  assert.match(shortSkills(SUITE).find((s) => s.name === 'pp-release').content, /ppc incidents/);
});
