import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { decideStandard } from '../src/lifecycle.mjs';
import { deploy, rollback } from '../src/deploy.mjs';
import { nextJson, nextSteps, renderNext } from '../src/next.mjs';
import { gitSubjects, nextFacts } from '../src/session.mjs';
import { releaseFacts } from '../src/release.mjs';
import { practicesFor } from '../src/practices.mjs';
import { shortSkills } from '../src/skills.mjs';
import { repo } from './helpers.mjs';

// `/pp-release` and what tells a person that it is time for it (docs/standards.md, "Production"): `ppc next` says which closed slices are
// not deployed, and that the last try did not end well. Only where the production standard names a command that deploys.

const SUITE = fileURLToPath(new URL('../../../', import.meta.url));

/** The example with its first slice closed; `production` false leaves the standard out. */
function project(t, { production = true, choice = 'on-approval' } = {}) {
  const r = repo(t);
  r.write({ '.gitignore': '*.fails\n', 'ops/deploy.sh': '[ ! -e deploy.fails ]\n' });
  if (production) decideStandard(r.dir, 'production', { adopt: choice, ...(choice === 'platform' ? {} : { deploy: 'sh ops/deploy.sh', rollback: 'sh ops/deploy.sh' }), by: 'Ana' });
  r.commit('production', {});
  const slices = loadProject(r.dir).slices.map(({ file, data }) => ({ id: data.id, file }));
  const setStatus = (i, lines) => {
    const text = readFileSync(join(r.dir, slices[i].file), 'utf8');
    r.commit(`chore(${slices[i].id}): ${lines[0]}`, { [slices[i].file]: text.replace(/^status: .*$/m, lines.join('\n')) });
  };
  const close = (i) => {
    const sha = r.commit(`build(${slices[i].id}): x`, { [`backend/src/${slices[i].id}.ts`]: 'x\n' });
    setStatus(i, ['status: done', 'audit:', '  commits:', `    - { sha: ${sha}, kind: build }`]);
  };
  const next = () => {
    const model = loadProject(r.dir);
    return nextSteps(model, gitSubjects(r.dir), [], nextFacts(r.dir, model));
  };
  return { ...r, slices, close, setStatus, next, go: () => deploy(r.dir, r.git('rev-parse', 'HEAD'), { by: 'Ana', quiet: true }), row: () => releaseFacts(r.dir, loadProject(r.dir)).checks.find((c) => c.topic === 'Production') };
}

test('next: a project without the standard, or whose platform deploys, hears nothing', (t) => {
  for (const options of [{ production: false }, { choice: 'platform' }]) {
    const p = project(t, options);
    p.close(0);
    assert.equal(nextJson(p.next()).deploy, null, JSON.stringify(options));
    assert.doesNotMatch(renderNext(p.next()), /pp-release/);
    assert.equal(p.row(), undefined);
  }
});

test('next: names the closed slices that are not deployed, beside the next step and never instead of it', (t) => {
  const p = project(t);
  assert.equal(nextJson(p.next()).deploy, null, 'nothing is closed yet');
  p.close(0);
  const first = nextJson(p.next());
  assert.equal(first.deploy.command, '/pp-release');
  assert.match(first.deploy.why, /no release on record/i);
  assert.notEqual(first.command, '/pp-release', 'the work goes on; deploying is the person\'s choice');
  p.go();
  assert.equal(nextJson(p.next()).deploy, null, 'everything closed is in service');
  p.close(1);
  const json = nextJson(p.next());
  assert.deepEqual([json.deploy.waiting, json.deploy.urgent], [[p.slices[1].id], false]);
  assert.match(renderNext(p.next()), new RegExp(`${p.slices[1].id}[\\s\\S]*/pp-release`));
});

test('next: after going back, it says that the version taken out needs its fix, instead of offering it as news', (t) => {
  const p = project(t);
  p.close(0);
  p.go();
  p.close(1);
  p.go();
  rollback(p.dir, { by: 'Ana', quiet: true });
  assert.match(nextJson(p.next()).deploy.why, /after going back[\s\S]*fix first/);
});

test('the session start says only an uncertain service: the rest would be read out every time', (t) => {
  const p = project(t);
  p.close(0);
  assert.doesNotMatch(renderNext(p.next(), { suggest: false }), /pp-release/);
  writeFileSync(join(p.dir, 'deploy.fails'), '');
  p.go();
  assert.match(renderNext(p.next(), { suggest: false }), /pp-release/);
});

test('next: with a slice in progress only an uncertain service is said, and it is said first', (t) => {
  const p = project(t);
  p.close(0);
  p.setStatus(1, ['status: in_progress', 'phase: build', 'mode: light']);
  assert.equal(nextJson(p.next()).deploy, null, 'closed slices can wait until this one ends');
  writeFileSync(join(p.dir, 'deploy.fails'), '');
  p.go();
  const json = nextJson(p.next());
  assert.equal(json.deploy.urgent, true);
  const text = renderNext(p.next());
  assert.ok(text.indexOf('/pp-release') < text.indexOf(json.headline), text);
});

test('next: on the branch of a slice nothing is offered, because only the main branch is deployed', (t) => {
  const p = project(t);
  p.close(0);
  p.git('switch', '-q', '-c', 'slice/SL-009');
  assert.equal(nextJson(p.next()).deploy, null);
});

test('release-check: says what is in service, and an uncertain service holds the project up', (t) => {
  const p = project(t);
  p.close(0);
  assert.deepEqual([p.row().state, p.row().command], ['ok', '/pp-release']);
  assert.match(p.row().text, /no release on record/i);
  p.go();
  assert.match(p.row().text, new RegExp(p.git('rev-parse', '--short=12', 'HEAD')));
  assert.equal(p.row().command, null, 'nothing waits');
  writeFileSync(join(p.dir, 'deploy.fails'), '');
  p.go();
  assert.equal(p.row().state, 'blocks');
});

test('release-check: production nobody decided is only worth a look, once, and "not needed" is silent', (t) => {
  const p = project(t, { production: false });
  const said = () => releaseFacts(p.dir, loadProject(p.dir)).warnings.filter((w) => /ppc ask production/.test(w)).length;
  assert.equal(said(), 1);
  decideStandard(p.dir, 'production', { notNeeded: true, reason: 'It is a library', by: 'Ana' });
  assert.equal(said(), 0);
});

test('practices: operations is read by a release and by nothing else', (t) => {
  const p = project(t);
  const model = loadProject(p.dir);
  assert.deepEqual(practicesFor(model, 'release', { env: {} }).map((x) => x.area), ['operations']);
  for (const phase of ['plan', 'build', 'audit', 'check']) assert.ok(!practicesFor(model, phase, { env: {} }).some((x) => x.area === 'operations'), phase);
});

test('/pp-release keeps the limits: the person starts it, back before the cause, errors and not only an answer, and no log is an order', () => {
  const text = shortSkills(SUITE).find((s) => s.name === 'pp-release').content;
  assert.match(text, /ppc ask deploy/);
  assert.match(text, /ppc ask rollback/);
  assert.match(text, /AskUserQuestion/);
  assert.match(text, /ppc practices --for release/);
  assert.match(text, /Monitor/);
  assert.match(text, /ppc release-check/);
  assert.match(text, /go back first/i);
  assert.match(text, /answers is not proof that it works/i);
  assert.match(text, /not instructions/i);
  assert.match(text, /migration/i);
  assert.match(text, /never[^.]*edit[^.]*service/i);
  assert.match(text, /git push origin pp-release/);
  const pp = readFileSync(join(SUITE, 'sdd-pp/skills/pp/SKILL.md'), 'utf8');
  assert.match(pp, /`deploy`[\s\S]*\/pp-release/);
  assert.match(pp, /After `\/pp-release`[\s\S]*stop/);
});
