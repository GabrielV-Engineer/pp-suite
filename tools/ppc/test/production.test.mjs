import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { nextSteps } from '../src/next.mjs';
import { askFor } from '../src/decisions.mjs';
import { recommend, renderStandards, standardsLine } from '../src/standards.mjs';
import { decideStandard } from '../src/lifecycle.mjs';
import { EXAMPLE, CLI, repo } from './helpers.mjs';

// The production standard (docs/standards.md, "Production"): how a version reaches the people who use it. It is the only optional one:
// a project that says nothing about it must notice nothing.

const FILE = '.sddpp/standards.yaml';
const saved = (dir) => parseYaml(readFileSync(join(dir, FILE), 'utf8')).standards.find((s) => s.id === 'production');
const project = (t) => {
  const { dir } = repo(t);
  return dir;
};
const labels = (asked) => asked.questions[0].options.map((o) => o.label);
const commandOf = (label) => label.split(' — ').at(-1);

test('production: a project that has not decided it gets no warning, no question and no turn', () => {
  const m = loadProject(EXAMPLE);
  assert.ok(!m.standards.data.standards.some((s) => s.id === 'production'), 'the example says nothing about it');
  assert.ok(!validateModel(m).some((f) => /production/.test(f.message)));
  assert.doesNotMatch(JSON.stringify(nextSteps(m, [], [])), /production/);
  assert.doesNotMatch(renderStandards([], recommend(m.blueprint.data, {})).split('\n')[0], /of 7/, 'it is not one of those to decide');
});

test('production: taking every recommendation does not decide it', (t) => {
  const dir = project(t);
  writeFileSync(join(dir, FILE), 'standards: []\n');
  decideStandard(dir, undefined, { acceptRecommended: true, by: 'Ana' });
  assert.equal(saved(dir), undefined);
});

test('production: on-approval records the commands, and is refused without the one that deploys', (t) => {
  const dir = project(t);
  assert.throws(() => decideStandard(dir, 'production', { adopt: 'on-approval', by: 'Ana' }), /--deploy/);
  decideStandard(dir, 'production', { adopt: 'on-approval', deploy: 'npm run deploy', verify: 'npm run deploy:check', rollback: 'npm run rollback', ready: 'gh pr checks', by: 'Ana', today: '2026-12-30' });
  assert.deepEqual(saved(dir), { id: 'production', decision: 'adopt', choice: 'on-approval', deploy_command: 'npm run deploy', verify_command: 'npm run deploy:check', rollback_command: 'npm run rollback', ready_command: 'gh pr checks', decided_by: 'Ana', decided_on: '2026-12-30' });
  assert.deepEqual(validateModel(loadProject(dir)).filter((f) => f.file === FILE), []);
});

test('production: with platform there is no command to deploy, because the merge does it', (t) => {
  const dir = project(t);
  assert.throws(() => decideStandard(dir, 'production', { adopt: 'platform', deploy: 'vercel --prod', by: 'Ana' }), /platform/);
  decideStandard(dir, 'production', { adopt: 'platform', verify: 'curl -fsS https://shop.example/health', by: 'Ana' });
  assert.equal(saved(dir).verify_command, 'curl -fsS https://shop.example/health');
});

test('production: one command changes without repeating the others, and the earlier answer stays in the history', (t) => {
  const dir = project(t);
  decideStandard(dir, 'production', { adopt: 'on-approval', deploy: 'npm run deploy', rollback: 'npm run rollback', by: 'Ana' });
  decideStandard(dir, 'production', { verify: 'npm run deploy:check', by: 'Ana' });
  const now = saved(dir);
  assert.deepEqual([now.deploy_command, now.rollback_command, now.verify_command], ['npm run deploy', 'npm run rollback', 'npm run deploy:check']);
  assert.equal(now.history.length, 1);
  assert.equal(now.history[0].deploy_command, 'npm run deploy');
  assert.equal(now.history[0].verify_command, undefined);
});

test('production: its commands belong to it alone, and change only once it is adopted', (t) => {
  const dir = project(t);
  assert.throws(() => decideStandard(dir, 'security', { adopt: 'basic', deploy: 'npm run deploy', by: 'Ana' }), /only the production standard/);
  assert.throws(() => decideStandard(dir, 'production', { verify: 'npm run deploy:check', by: 'Ana' }), /not adopted/);
  assert.throws(() => decideStandard(dir, 'production', { notNeeded: true, reason: 'It runs on my laptop', deploy: 'npm run deploy', by: 'Ana' }), /only with --adopt/);
});

test('production: a command that carries a secret or a second line is refused', (t) => {
  const dir = project(t);
  for (const deploy of ['API_TOKEN=abc123 npm run deploy', 'deploy --token abc123', 'deploy --password=hunter2', 'curl -H "Authorization: Bearer abc123" https://x.example', 'curl https://ana:hunter2@x.example']) {
    assert.throws(() => decideStandard(dir, 'production', { adopt: 'on-approval', deploy, by: 'Ana' }), /secret/, deploy);
  }
  assert.throws(() => decideStandard(dir, 'production', { adopt: 'on-approval', deploy: 'npm run deploy\nrm -rf x', by: 'Ana' }), /one line/);
  // between the quotes of the panel's command the shell would write the variable's value, and the value would be in git
  for (const deploy of ['deploy --key $DEPLOY_KEY', 'deploy `cat key`']) {
    assert.throws(() => decideStandard(dir, 'production', { adopt: 'on-approval', deploy, by: 'Ana' }), /script of the project/, deploy);
    assert.throws(() => askFor(loadProject(dir), 'production', { deploy }), /script of the project/, deploy);
  }
  assert.equal(saved(dir), undefined);
});

test('production: not needed and later are answers too', (t) => {
  const dir = project(t);
  decideStandard(dir, 'production', { notNeeded: true, reason: 'It is a library', by: 'Ana' });
  assert.equal(saved(dir).decision, 'not_needed');
  decideStandard(dir, 'production', { later: true, trigger: 'infra_component', by: 'Ana' });
  assert.equal(saved(dir).decision, 'later');
  assert.deepEqual(validateModel(loadProject(dir)).filter((f) => f.file === FILE), []);
});

test('SCHEMA: on-approval needs its command, platform refuses one, and no other standard has them', () => {
  const m = loadProject(EXAMPLE);
  const who = { decided_by: 'Ana', decided_on: '2026-12-30' };
  const bad = (entry) => {
    m.standards = { file: FILE, data: { standards: [entry] } };
    return validateModel(m).some((f) => f.rule === 'SCHEMA');
  };
  assert.ok(bad({ id: 'production', decision: 'adopt', choice: 'on-approval', ...who }));
  assert.ok(bad({ id: 'production', decision: 'adopt', choice: 'platform', deploy_command: 'npm run deploy', ...who }));
  assert.ok(bad({ id: 'ci', decision: 'adopt', choice: 'local', verify_command: 'npm test', ...who }));
  assert.ok(bad({ id: 'production', decision: 'adopt', choice: 'basic', ...who }));
  assert.ok(!bad({ id: 'production', decision: 'adopt', choice: 'on-approval', deploy_command: 'npm run deploy', ...who }));
});

test('ask production: says what each way means, and offers no deploy without its command', (t) => {
  const asked = askFor(loadProject(project(t)), 'production');
  const [approval, platform, no] = labels(asked);
  assert.match(approval, /recommended/, 'nothing in the project says that a platform deploys it');
  assert.equal(commandOf(platform), 'ppc decide-standard production --adopt platform');
  assert.doesNotMatch(approval, / — /, 'it has no command yet: the agent proposes one and asks again');
  assert.match(asked.questions[0].options[0].description, /--deploy/);
  assert.match(commandOf(no), /^ppc decide-standard production --not-needed --reason ".+"$/);
});

test('ask production: puts the exact commands to the person, and the option it offers is the one that records them', (t) => {
  const dir = project(t);
  const asked = askFor(loadProject(dir), 'production', { deploy: 'npm run deploy', verify: 'npm run deploy:check', rollback: 'npm run rollback' });
  const [yes] = labels(asked);
  assert.equal(commandOf(yes), 'ppc decide-standard production --adopt on-approval --deploy "npm run deploy" --verify "npm run deploy:check" --rollback "npm run rollback"');
  for (const c of ['npm run deploy', 'npm run deploy:check', 'npm run rollback']) assert.ok(asked.questions[0].question.includes(`\`${c}\``), c);
  const only = askFor(loadProject(dir), 'production', { verify: 'npm run deploy:check' });
  assert.equal(commandOf(labels(only)[0]), 'ppc decide-standard production --adopt platform --verify "npm run deploy:check"', 'with no deploy command, the platform deploys');
  assert.throws(() => askFor(loadProject(dir), 'production', { deploy: 'deploy --token abc123' }), /secret/);
});

test('ask production: a missing way back is said before the person decides', (t) => {
  const asked = askFor(loadProject(project(t)), 'production', { deploy: 'npm run deploy' });
  assert.match(asked.questions[0].question, /no command to go back/i);
  assert.match(asked.questions[0].question, /no command checks/i);
});

test('ask production: once it is adopted, one more command is added and the rest is kept', (t) => {
  const dir = project(t);
  decideStandard(dir, 'production', { adopt: 'on-approval', deploy: 'npm run deploy', by: 'Ana' });
  const asked = askFor(loadProject(dir), 'production', { rollback: 'npm run rollback' });
  assert.equal(commandOf(labels(asked)[0]), 'ppc decide-standard production --rollback "npm run rollback"');
});

test('production: what is decided is shown by ppc standards and named in the constitution', (t) => {
  const dir = project(t);
  decideStandard(dir, 'production', { adopt: 'on-approval', deploy: 'npm run deploy', by: 'Ana' });
  const list = loadProject(dir).standards.data.standards;
  const text = renderStandards(list, {}, { only: 'production' });
  assert.match(text, /on-approval/);
  assert.match(text, /npm run deploy/);
  assert.match(text, /Returns with:\s+nothing/);
  assert.match(standardsLine(list), /production on-approval/);
});

test('recommend production: the platform when its file is in the repository, else the person\'s click', (t) => {
  const dir = project(t);
  const bp = loadProject(dir).blueprint.data;
  assert.equal(recommend(bp, {}).production.choice, 'on-approval');
  assert.equal(recommend(bp, { hosting: ['vercel.json'] }).production.choice, 'platform');
  writeFileSync(join(dir, 'vercel.json'), '{}');
  assert.deepEqual(loadProject(dir).facts.hosting, ['vercel.json']);
});

test('CLI: the command the panel offers is the one ppc runs', (t) => {
  const dir = project(t);
  const ppc = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });
  const asked = ppc('ask', 'production', '--deploy', 'npm run deploy', '--rollback', 'npm run rollback');
  assert.equal(asked.status, 0, asked.stderr);
  const done = ppc('decide-standard', 'production', '--adopt', 'on-approval', '--deploy', 'npm run deploy', '--rollback', 'npm run rollback', '--by', 'Ana');
  assert.equal(done.status, 0, done.stderr);
  assert.equal(saved(dir).rollback_command, 'npm run rollback');
});
