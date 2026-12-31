import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { loadProject } from '../src/load.mjs';
import { askFor } from '../src/decisions.mjs';
import { decideStandard } from '../src/lifecycle.mjs';
import { deploy, rollback, releaseState, renderReleases } from '../src/deploy.mjs';
import { CLI, repo } from './helpers.mjs';

// `ppc deploy` and `ppc rollback` (docs/standards.md, "Production"): the project's own commands, run only when a person picks them, each
// try recorded in an annotated tag. The scripts here write what they did to a file git ignores.

const SCRIPT = (name) => `echo "${name} $(git rev-parse HEAD)" >> service.log\n[ ! -e ${name}.fails ]\n`;

/** A project on main whose production commands are scripts of its own; `break_(name)` makes one fail, `mend(name)` repairs it. */
function project(t, { commands = {}, choice = 'on-approval' } = {}) {
  const r = repo(t);
  r.write({ '.gitignore': 'service.log\n*.fails\n', 'ops/deploy.sh': SCRIPT('deploy'), 'ops/verify.sh': SCRIPT('verify'), 'ops/rollback.sh': SCRIPT('rollback'), 'ops/ready.sh': SCRIPT('ready') });
  const all = { ...(choice === 'platform' ? {} : { deploy: 'sh ops/deploy.sh' }), verify: 'sh ops/verify.sh', rollback: 'sh ops/rollback.sh', ...commands };
  decideStandard(r.dir, 'production', { adopt: choice, by: 'Ana', ...Object.fromEntries(Object.entries(all).filter(([, c]) => c)) });
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'production');
  const head = () => r.git('rev-parse', 'HEAD');
  return {
    ...r,
    head,
    ran: () => (existsSync(join(r.dir, 'service.log')) ? readFileSync(join(r.dir, 'service.log'), 'utf8').trim().split('\n').map((l) => l.split(' ')[0]) : []),
    break_: (name) => writeFileSync(join(r.dir, `${name}.fails`), ''),
    mend: (name) => rmSync(join(r.dir, `${name}.fails`)),
    next: (n) => r.commit(`version ${n}`, { 'version.txt': `${n}\n` }),
    go: () => deploy(r.dir, head(), { by: 'Ana', quiet: true }),
    back: () => rollback(r.dir, { by: 'Ana', quiet: true }),
    state: () => releaseState(r.dir),
  };
}
const labels = (asked) => asked.questions[0].options.map((o) => o.label);
const commandOf = (label) => label.split(' — ').at(-1);

test('deploy: runs the command, checks the version and records both in an annotated tag on that commit', (t) => {
  const p = project(t);
  const done = p.go();
  assert.equal(done.ok, true);
  assert.deepEqual(p.ran(), ['deploy', 'verify']);
  assert.equal(p.git('rev-parse', 'pp-release/001^{commit}'), p.head());
  assert.equal(p.git('cat-file', '-t', 'pp-release/001'), 'tag');
  const { current, previous, broken } = p.state();
  assert.equal(current.commit, p.head());
  assert.equal(current.by, 'Ana');
  assert.deepEqual([previous, broken], [null, false]);
  assert.equal(p.git('status', '--porcelain'), '', 'nothing is written in the project: a commit could start another deploy');
});

test('the commands are told which version it is and whether it goes in or back', (t) => {
  const p = project(t);
  const say = 'echo "$PP_RELEASE_KIND ${PP_RELEASE_VERSION:-unknown}" >> service.log\n';
  p.commit('say', { 'ops/deploy.sh': say, 'ops/rollback.sh': say, 'ops/verify.sh': 'true\n' });
  p.back();
  const one = p.head();
  p.go();
  p.next(2);
  p.go();
  p.back();
  assert.deepEqual(readFileSync(join(p.dir, 'service.log'), 'utf8').trim().split('\n'), ['rollback unknown', `deploy ${one}`, `deploy ${p.head()}`, `rollback ${one}`]);
});

test('the script of the docs marks the version in Sentry and Grafana, and never makes a deploy fail', (t) => {
  const docs = readFileSync(new URL('../../../docs/standards.md', import.meta.url), 'utf8');
  const script = /```sh\n(#!\/bin\/sh\n# mark-release[\s\S]*?)```/.exec(docs)[1];
  const p = project(t);
  const tools = join(p.dir, '../tools-of-the-test');
  mkdirSync(tools, { recursive: true });
  t.after(() => rmSync(tools, { recursive: true, force: true }));
  const calls = join(tools, 'calls');
  const fake = (code) => ['sentry', 'gcx'].forEach((name) => {
    writeFileSync(join(tools, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\n${name === 'gcx' ? `cat >> "${calls}"; echo >> "${calls}"\n` : ''}exit ${code}\n`);
    chmodSync(join(tools, name), 0o755);
  });
  p.write({ 'mark.sh': script });
  const run = (env) => {
    rmSync(calls, { force: true });
    const r = spawnSync('sh', ['mark.sh'], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, PATH: `${tools}:${process.env.PATH}`, ...env } });
    return { ...r, calls: existsSync(calls) ? readFileSync(calls, 'utf8') : '' };
  };
  const sha = p.head();
  fake(0);
  let r = run({ PP_RELEASE_KIND: 'rollback', PP_RELEASE_VERSION: sha });
  assert.equal(r.status, 0);
  assert.match(r.calls, new RegExp(`sentry release create acme/shop@${sha} --project shop --finalize\\nsentry release deploy acme/shop@${sha} production`));
  assert.deepEqual(JSON.parse(r.calls.split('\n').find((l) => l.startsWith('{'))), { text: `shop ${sha} in service (rollback)`, tags: ['deploy', 'shop'] });
  fake(1);
  r = run({ PP_RELEASE_KIND: 'deploy', PP_RELEASE_VERSION: sha });
  assert.equal(r.status, 0, 'the version is in service whether or not it was marked');
  assert.match(r.stderr, /Sentry was not told[\s\S]*Grafana was not told/);
  r = run({ PP_RELEASE_KIND: 'rollback', PP_RELEASE_VERSION: '' });
  assert.deepEqual([r.status, r.calls], [0, ''], 'a version nobody knows is not marked');
  assert.match(r.stderr, /not known/);
});

test('deploy: only the commit the person picked, on the main branch, with nothing uncommitted', (t) => {
  const p = project(t);
  const seen = p.head();
  p.next(2);
  assert.throws(() => deploy(p.dir, seen, { by: 'Ana', quiet: true }), /is not what is checked out/);
  assert.throws(() => deploy(p.dir, undefined, { by: 'Ana', quiet: true }), /ppc ask deploy/);
  assert.throws(() => deploy(p.dir, p.head(), { quiet: true }), /--by/);
  p.write({ 'loose.txt': 'x\n' });
  assert.throws(p.go, /not in any commit/);
  rmSync(join(p.dir, 'loose.txt'));
  p.git('switch', '-q', '-c', 'slice/SL-009');
  assert.throws(p.go, /main branch/);
  assert.deepEqual(p.ran(), []);
  assert.equal(p.git('tag', '--list'), '');
});

test('deploy: a short id of the commit is enough, and it is the one the panel offers', (t) => {
  const p = project(t);
  assert.equal(deploy(p.dir, p.head().slice(0, 12), { by: 'Ana', quiet: true }).ok, true);
});

test('deploy: the command that says whether the commit is ready goes first, and stops it', (t) => {
  const p = project(t, { commands: { ready: 'sh ops/ready.sh' } });
  p.break_('ready');
  assert.throws(p.go, /sh ops\/ready\.sh/);
  assert.deepEqual(p.ran(), ['ready']);
  assert.equal(p.git('tag', '--list'), '', 'nothing was tried, so nothing is recorded');
  p.mend('ready');
  p.go();
  assert.deepEqual(p.ran(), ['ready', 'ready', 'deploy', 'verify']);
});

test('deploy: is refused when production is not decided, not needed, or the platform does it', (t) => {
  const plain = repo(t);
  assert.throws(() => deploy(plain.dir, plain.git('rev-parse', 'HEAD'), { by: 'Ana', quiet: true }), /ppc ask production/);
  const p = project(t, { choice: 'platform' });
  assert.throws(p.go, /platform deploys/);
});

test('deploy: a version that does not answer is not in service, and going back is what it says to do first', (t) => {
  const p = project(t);
  const good = p.head();
  p.go();
  p.next(2);
  p.break_('verify');
  const done = p.go();
  assert.equal(done.ok, false);
  assert.match(done.text, /ppc ask rollback/);
  const s = p.state();
  assert.equal(s.current.commit, good, 'the last that answered');
  assert.equal(s.broken, true);
  assert.equal(s.releases.at(-1).result, 'not-answering');
});

test('deploy: a command that fails is recorded as failed, and the check does not run', (t) => {
  const p = project(t);
  p.break_('deploy');
  assert.equal(p.go().ok, false);
  assert.deepEqual(p.ran(), ['deploy']);
  const s = p.state();
  assert.deepEqual([s.current, s.broken, s.releases.at(-1).result], [null, true, 'failed']);
});

test('deploy: with no command that checks, it says that nobody did', (t) => {
  const p = project(t, { commands: { verify: null } });
  const done = p.go();
  assert.equal(done.ok, true);
  assert.match(done.text, /no command checks/i);
  assert.equal(p.state().current.checked, false);
});

test('rollback: goes to the version before, and after a failed deploy to the last that answered', (t) => {
  const p = project(t);
  const one = p.head();
  p.go();
  const two = p.next(2);
  p.go();
  assert.equal(p.back().ok, true);
  let s = p.state();
  assert.deepEqual([s.current.commit, s.previous, s.broken], [one, null, false]);
  assert.equal(p.git('rev-parse', 'pp-release/003^{commit}'), one, 'the tag is on the version in service, not on the one checked out');

  p.go();
  assert.equal(p.state().current.commit, two);
  p.next(3);
  p.break_('deploy');
  p.go();
  p.back();
  s = p.state();
  assert.deepEqual([s.current.commit, s.broken], [two, false]);
});

test('rollback: it is for an emergency, so another branch, changes without a commit or an unknown past do not stop it', (t) => {
  const p = project(t);
  p.git('switch', '-q', '-c', 'slice/SL-009');
  p.write({ 'loose.txt': 'x\n' });
  const done = p.back();
  assert.equal(done.ok, true);
  assert.match(done.text, /which version/i);
  assert.equal(p.state().current, null, 'the command knew what was before; the records do not');
  assert.deepEqual(p.ran(), ['rollback', 'verify']);
});

test('rollback: without its command it says so, and a failed one is recorded', (t) => {
  const none = project(t, { commands: { rollback: null } });
  assert.throws(none.back, /--rollback/);
  const p = project(t);
  p.go();
  p.next(2);
  p.go();
  p.break_('rollback');
  assert.equal(p.back().ok, false);
  assert.equal(p.state().broken, true);
});

test('deploying the same version again does not lose the one to go back to', (t) => {
  const p = project(t);
  const one = p.head();
  p.go();
  p.next(2);
  p.go();
  p.go();
  assert.equal(p.state().previous.commit, one);
});

test('a deploy cut in the middle leaves the service unknown, and two at once are refused', async (t) => {
  const p = project(t);
  p.commit('slow', { 'ops/deploy.sh': 'echo started >> service.log\nsleep 20\n' });
  const child = spawn(process.execPath, [CLI, 'deploy', p.head(), '--by', 'Ana'], { cwd: p.dir, stdio: 'ignore', detached: true });
  for (let i = 0; i < 100 && !p.ran().length; i++) await wait(100);
  assert.throws(p.go, /under way/);
  process.kill(-child.pid, 'SIGKILL');
  await new Promise((done) => child.on('exit', done));
  const s = p.state();
  assert.equal(s.broken, true);
  assert.equal(s.unfinished.commit, p.head());
  p.commit('fast again', { 'ops/deploy.sh': SCRIPT('deploy') });
  p.go();
  assert.deepEqual([p.state().broken, p.state().unfinished], [false, null]);
});

test('the slices that wait to be deployed are those closed after the version in service', (t) => {
  const p = project(t);
  const { file, data } = loadProject(p.dir).slices[0];
  p.next(1);
  assert.equal(p.state().waiting, null, 'with no release on record there is nothing to compare with');
  p.go();
  assert.deepEqual(p.state().waiting, []);
  p.next(2);
  assert.deepEqual(p.state().waiting, [], 'a commit that closes no slice is not one');
  const built = p.next(3);
  const text = readFileSync(join(p.dir, file), 'utf8').replace(/^status: .*$/m, `status: done\naudit:\n  commits:\n    - { sha: ${built}, kind: build }`);
  p.commit(`chore(${data.id}): close slice`, { [file]: text });
  assert.deepEqual(p.state().waiting, [data.id]);
  assert.match(askFor(loadProject(p.dir), 'deploy').questions[0].question, new RegExp(`It adds ${data.id}`));
  const model = loadProject(p.dir);
  assert.doesNotMatch(askFor(model, 'deploy').questions[0].question, /Nobody has looked/);
  model.slices.find((s) => s.data.id === data.id).data.approved_under = 'DEL-001';
  assert.match(askFor(model, 'deploy').questions[0].question, new RegExp(`Nobody has looked at ${data.id}, which started without asking you`));
  p.go();
  assert.deepEqual(p.state().waiting, []);
});

test('ask deploy: names the commit and carries it, says whether there is a way back, and what it does not undo', (t) => {
  const p = project(t);
  const asked = askFor(loadProject(p.dir), 'deploy');
  assert.equal(commandOf(labels(asked)[0]), `ppc deploy ${p.head().slice(0, 12)}`);
  assert.match(asked.questions[0].question, /first/i);
  assert.match(asked.questions[0].question, /sh ops\/deploy\.sh/);
  p.go();
  p.next(2);
  assert.match(askFor(loadProject(p.dir), 'deploy').questions[0].question, /database/);
  const none = project(t, { commands: { rollback: null } });
  assert.match(askFor(loadProject(none.dir), 'deploy').questions[0].question, /no command to go back/i);
});

test('ask deploy: what would be refused is not asked', (t) => {
  const p = project(t);
  p.write({ 'loose.txt': 'x\n' });
  assert.throws(() => askFor(loadProject(p.dir), 'deploy'), /not in any commit/);
});

test('ask rollback: says which version it returns to', (t) => {
  const p = project(t);
  const one = p.head();
  p.go();
  p.next(2);
  p.go();
  const asked = askFor(loadProject(p.dir), 'rollback');
  assert.equal(commandOf(labels(asked)[0]), 'ppc rollback');
  assert.ok(asked.questions[0].question.includes(one.slice(0, 12)));
});

test('ppc releases: what is in service, who put it there, and every try', (t) => {
  const p = project(t);
  assert.match(renderReleases(p.state()), /no release/i);
  p.go();
  p.next(2);
  p.break_('deploy');
  p.go();
  const text = renderReleases(p.state());
  assert.match(text, /pp-release\/001/);
  assert.match(text, /failed/);
  assert.match(text, /Ana/);
});

test('CLI: deploy, releases and rollback, and a failed deploy ends with 1', (t) => {
  const p = project(t);
  const ppc = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: p.dir, encoding: 'utf8' });
  assert.equal(ppc('deploy').status, 1);
  assert.equal(ppc('deploy', p.head()).status, 0, 'the name comes from git');
  assert.equal(JSON.parse(ppc('releases', '--json').stdout).current.commit, p.head());
  assert.equal(ppc('rollback').status, 0);
  p.break_('deploy');
  const failed = ppc('deploy', p.head());
  assert.equal(failed.status, 1);
  assert.match(failed.stdout + failed.stderr, /ppc ask rollback/);
});

test('the first deploy does not promise a way back: no earlier version is on record', (t) => {
  const p = project(t);
  const asked = () => askFor(loadProject(p.dir), 'deploy').questions[0].question;
  assert.match(asked(), /No earlier version is on record/);
  assert.doesNotMatch(asked(), /You can go back after/);
  deploy(p.dir, p.git('rev-parse', 'HEAD'), { by: 'Ana', quiet: true });
  p.commit('feat: more', { 'more.txt': 'x\n' });
  assert.match(asked(), /You can go back after/);
});
