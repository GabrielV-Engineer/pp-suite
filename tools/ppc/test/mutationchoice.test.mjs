import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { closedNow, measureClosed, mutationInCi, mutationWorkflow } from '../src/cimutation.mjs';
import { askFor } from '../src/decisions.mjs';
import { LifecycleError, approve, decideStandard, finish, mutate, start } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { mutationDue } from '../src/mutationchoice.mjs';
import { checkSetup, renderCheck, renderSetup, toolsNeeded } from '../src/mutationsetup.mjs';
import { nextSteps } from '../src/next.mjs';
import { validateModel } from '../src/validate.mjs';
import { lines, repo } from './helpers.mjs';

// Whether the project measures how much its tests notice (docs/mutation-testing.md): asked once, when a high-risk slice is ahead, and never
// where there is none.

const BIN = fileURLToPath(new URL('../bin/ppc.mjs', import.meta.url));
const ppc = (dir, ...args) => spawnSync(process.execPath, [BIN, ...args], { cwd: dir, encoding: 'utf8' });
const RISK = 'risk: { of: [money], reason: "a charge made twice cannot be told from a real one" }';
const read = (r, f) => readFileSync(join(r.dir, f), 'utf8');
const errorsOf = (r) => validateModel(loadProject(r.dir)).filter((f) => f.severity === 'error').map((f) => f.message);

/** The example with its first slice planned and, unless told otherwise, of high risk. */
function project(t, { risk = true, gate } = {}) {
  const r = repo(t);
  const { file } = loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001');
  r.commit('plan', {
    [file]: read(r, file).replace(/^status: .*$/m, `status: planned${risk ? `\n${RISK}` : ''}`).replace(/^approved_by: .*\n/m, ''),
    '.architect/blueprint.yaml': read(r, '.architect/blueprint.yaml').replace(/^\s*min_mutation_score:.*\n/m, '').replace('budgets:', `default_mode: light\nbudgets:${gate ? `\n  min_mutation_score: ${gate}` : ''}`),
  });
  return r;
}
const save = (r) => { r.git('add', '-A'); r.git('commit', '-q', '-m', 'chore: records'); };
const yes = (r, adopt = 'close', more = {}) => { decideStandard(r.dir, 'mutation', { adopt, by: 'Ana', ...more }); save(r); };
const waiting = (r, facts = {}) => nextSteps(loadProject(r.dir), [], [], facts).waiting.filter((w) => /mutation/.test(w.command ?? ''));
const labels = (r, id = 'mutation', options = {}) => askFor(loadProject(r.dir), id, options).questions[0].options.map((o) => o.label);
const own = (r) => loadProject(r.dir).standards.data.standards.find((s) => s.id === 'mutation');
const adoptCi = (r) => { decideStandard(r.dir, 'ci', { adopt: 'github', by: 'Ana' }); save(r); };

/** That slice being built, with the files given. */
function building(r, files = { 'src/charge.js': lines(5), 'tests/charge.test.js': lines(3) }) {
  approve(r.dir, 'SL-001', { by: 'Ana', mode: 'light' });
  save(r);
  start(r.dir, 'SL-001');
  save(r);
  return { commits: [{ sha: r.commit('build(SL-001): charge', files), kind: 'build' }], tests_added: 1 };
}
const STRYKER = `#!/usr/bin/env node
const fs = require('fs');
const files = process.argv[process.argv.indexOf('--mutate') + 1].split(',');
const change = (status) => ({ status, mutatorName: 'X', replacement: 'y', location: { start: { line: 2 } } });
fs.mkdirSync('reports/mutation', { recursive: true });
fs.writeFileSync('reports/mutation/mutation.json', JSON.stringify({ files: Object.fromEntries(files.map((f) => [f, { mutants: [change('Killed'), change('Survived')] }])) }));
`;
function withStryker(r) {
  for (const [f, text] of Object.entries({ 'node_modules/@stryker-mutator/core/package.json': '{}', 'node_modules/.bin/stryker': STRYKER })) { mkdirSync(dirname(join(r.dir, f)), { recursive: true }); writeFileSync(join(r.dir, f), text); }
  chmodSync(join(r.dir, 'node_modules/.bin/stryker'), 0o755);
  r.commit('chore: ignore', { '.gitignore': 'node_modules/\nreports/\n' });
}

test('a project with no high-risk slice never hears of it, and one with a gate does not need the question', (t) => {
  assert.deepEqual(waiting(project(t, { risk: false })), []);
  assert.deepEqual(waiting(project(t, { gate: 0.8 })), []);
});

test('with a high-risk slice ahead it waits for the person, once, and holds nothing up', (t) => {
  const r = project(t);
  const next = nextSteps(loadProject(r.dir), [], []);
  assert.deepEqual(waiting(r).map((w) => [w.who, w.command]), [['human', 'ppc ask mutation']]);
  assert.match(next.actions[0].command, /ppc approve SL-001/);
  yes(r);
  assert.deepEqual(waiting(r).map((w) => [w.who, w.command]), [['agent', 'ppc mutation --setup']]);
  assert.deepEqual(waiting(r, { mutationProved: true }), []);
});

test('the question says why, what the tool is and what each answer does', (t) => {
  const r = project(t);
  r.commit('code', { 'src/a.js': 'x\n' });
  const { question } = askFor(loadProject(r.dir), 'mutation').questions[0];
  assert.match(question, /SL-001.*high risk.*charge made twice.*minutes.*Stryker \(Apache-2\.0\)/s);
  assert.deepEqual(labels(r).map((l) => l.split(' — ')[1]), ['ppc decide-standard mutation --adopt close', 'ppc decide-standard mutation --later --trigger high_risk_slice', 'ppc decide-standard mutation --not-needed --reason "not needed, decided in the panel"']);
  adoptCi(r);
  assert.match(labels(r)[0], /CI \(recommended\) — ppc decide-standard mutation --adopt close-ci/);
  assert.equal(labels(r).length, 4);
});

test('every answer the question offers is one the command takes, and the contract holds', (t) => {
  const r = project(t);
  adoptCi(r);
  for (const label of labels(r)) {
    const args = label.split(' — ')[1].match(/"[^"]*"|\S+/g).slice(1).map((a) => a.replace(/^"|"$/g, ''));
    const done = ppc(r.dir, ...args, '--by', 'Ana');
    assert.equal(done.status, 0, `${label}\n${done.stderr}`);
    assert.deepEqual(errorsOf(r), []);
  }
});

test('later asks again only when a newer high-risk slice is planned', (t) => {
  const r = project(t);
  decideStandard(r.dir, 'mutation', { later: true, trigger: 'high_risk_slice', by: 'Ana' });
  assert.equal(own(r).after, 'SL-001');
  assert.equal(mutationDue(loadProject(r.dir)), null);
  const model = loadProject(r.dir);
  model.slices.push({ file: 'x', data: { ...model.slices.find((s) => s.data.id === 'SL-001').data, id: 'SL-090' } });
  assert.equal(mutationDue(model).id, 'SL-090');
});

test('only mutation waits for a high-risk slice, and it takes no rule of its own', (t) => {
  const r = project(t);
  assert.throws(() => decideStandard(r.dir, 'security', { later: true, trigger: 'high_risk_slice', by: 'Ana' }), LifecycleError);
  assert.throws(() => decideStandard(r.dir, 'mutation', { later: true, trigger: 'git_remote', by: 'Ana' }), LifecycleError);
  assert.throws(() => decideStandard(r.dir, 'mutation', { adopt: 'custom', details: 'as we like it', by: 'Ana' }), /not a choice/);
});

test('turned off: it is not offered or asked again, and turned on again it keeps the command a person read', (t) => {
  const r = project(t);
  yes(r);
  decideStandard(r.dir, 'mutation', { command: 'sh scripts/mutate.sh', by: 'Ana' });
  assert.match(labels(r).join('\n'), /Turn it off — .*--not-needed[\s\S]*Leave it as it is/);
  decideStandard(r.dir, 'mutation', { notNeeded: true, reason: 'not needed, decided in the panel', by: 'Ana' });
  save(r);
  assert.equal(own(r).mutation_command, undefined);
  assert.deepEqual(waiting(r), []);
  building(r);
  assert.throws(() => askFor(loadProject(r.dir), 'SL-001', { mutation: true }), /turned mutation testing off/);
  yes(r);
  assert.equal(own(r).mutation_command, 'sh scripts/mutate.sh');
  assert.deepEqual(errorsOf(r), []);
});

test('the command of the project goes through its own question, and one with a secret is refused', (t) => {
  const r = project(t);
  assert.throws(() => askFor(loadProject(r.dir), 'mutation', { command: 'make mutate' }), /nobody said yes/);
  yes(r);
  assert.match(labels(r, 'mutation', { command: 'make mutate' })[0], /— ppc decide-standard mutation --command "make mutate"$/);
  assert.throws(() => askFor(loadProject(r.dir), 'mutation', { command: 'TOKEN=abc make' }), /secret/);
  assert.throws(() => decideStandard(r.dir, 'mutation', { command: 'TOKEN=abc make', by: 'Ana' }), /secret/);
  const { decided_on } = own(r);
  decideStandard(r.dir, 'mutation', { command: 'make mutate', by: 'Ana', today: '2099-01-01' });
  assert.deepEqual([own(r).mutation_command, own(r).decided_on], ['make mutate', decided_on]);
  decideStandard(r.dir, 'mutation', { command: 'none', by: 'Ana' });
  assert.equal(own(r).mutation_command, undefined);
});

test('after a yes nobody is asked at each slice, and a close with no run says that it was asked for', (t) => {
  const r = project(t);
  yes(r);
  const audit = building(r);
  assert.throws(() => askFor(loadProject(r.dir), 'SL-001', { mutation: true }), /already said yes.*ppc mutation --slice SL-001/);
  assert.match(finish(r.dir, 'SL-001', audit).mutation, /NOT RUN.*asked for it/);
});

test('a slice with a language that could not be measured says so in the close, beside the score of the rest', (t) => {
  const r = project(t);
  yes(r, 'close', { command: `${process.execPath} m.mjs` });
  const audit = building(r, { 'src/charge.js': lines(5), 'src/other.lua': lines(5), 'tests/charge.test.js': lines(3), 'm.mjs': "import { writeFileSync } from 'node:fs';\nwriteFileSync(process.env.PP_MUTATION_REPORT, JSON.stringify({ files: { 'src/charge.js': { mutants: [{ status: 'Killed' }] } } }));\n" });
  const done = mutate(r.dir, { slice: 'SL-001' });
  assert.equal(done.score, 1);
  assert.ok(done.untouched.includes('src/other.lua'));
  assert.match(finish(r.dir, 'SL-001', audit).mutation, /score 1/);
});

test('when nothing at all could be measured, ppc mutation fails and says how to set it up: it is no result', (t) => {
  const r = project(t);
  building(r);
  assert.throws(() => mutate(r.dir, { slice: 'SL-001' }), /not known in src\/charge\.js.*Stryker[\s\S]*ppc mutation --setup/);
});

test('the gate of the design: a tool that is there and fails holds the close', (t) => {
  const r = project(t, { gate: 0.8 });
  const audit = building(r);
  assert.throws(() => finish(r.dir, 'SL-001', audit), /could not be measured in src\/charge\.js[\s\S]*Stryker/);
});

// ── setting it up ────────────────────────────────────────────────
test('setup: what to install and write, for the tests the project has, and ppc installs nothing', (t) => {
  const r = project(t);
  r.commit('code', { 'src/a.ts': lines(30), 'package.json': JSON.stringify({ scripts: { test: 'vitest run' }, devDependencies: { vitest: '3.0.0' } }), 'pnpm-lock.yaml': '' });
  const text = renderSetup(r.dir, toolsNeeded(r.dir));
  assert.match(text, /Run: {4}pnpm add --save-dev @stryker-mutator\/core@[\d.]+ @stryker-mutator\/vitest-runner@/);
  assert.match(text, /Write: {2}stryker\.config\.json[\s\S]*"testRunner": "vitest"/);
  assert.match(text, /\.gitignore: \.stryker-tmp\//);
  assert.match(ppc(r.dir, 'mutation', '--setup').stdout, /ppc mutation --check/);
});

test('check: a run where no test notices anything proves nothing, and one that works is remembered', (t) => {
  const r = project(t);
  r.commit('code', { 'src/alone.js': lines(30), 'src/billing.js': lines(30), 'tests/billing.test.js': 'x\n' });
  const seen = [];
  const answer = (killed) => (root, [file]) => (seen.push(file), { killed, timeout: 0, survivors: [{}] });
  assert.equal(checkSetup(r.dir, { runner: answer(0) }).ok, false);
  assert.equal(seen[0], 'src/billing.js', 'the one a test is named after goes first');
  assert.ok(seen.length > 1 && seen.length <= 3);
  assert.equal(ppc(r.dir, 'mutation', '--check').status, 1, 'Stryker is not there');
  withStryker(r);
  const done = ppc(r.dir, 'mutation', '--check');
  assert.equal(done.status, 0, done.stdout + done.stderr);
  assert.match(done.stdout, /works.*Stryker.*src\/billing\.js, 1 fault noticed and 1 not/);
});

test('check: a package that cannot be measured is said, and the tool still works for the rest', (t) => {
  const r = project(t);
  r.commit('code', { 'one/stryker.config.json': '{}', 'one/billing.js': lines(30), 'two/stryker.config.json': '{}', 'two/shipping.js': lines(30) });
  const runner = (root, [file]) => ({ killed: file.startsWith('one/') ? 2 : 0, timeout: 0, survivors: [], ...(file.startsWith('one/') ? {} : { unknown: [{ why: 'there are no tests in this module' }] }) });
  const done = checkSetup(r.dir, { files: ['one/billing.js', 'two/shipping.js'], runner });
  assert.equal(done.ok, true);
  assert.match(renderCheck(done), /DOES NOT WORK Stryker in two\/: there are no tests[\s\S]*except where it says/);
});

// ── the CI ───────────────────────────────────────────────────────
function closedSlice(t, choice = 'close-ci') {
  const r = project(t);
  withStryker(r);
  yes(r, choice);
  const audit = building(r);
  const before = r.git('rev-parse', 'HEAD').toString().trim();
  finish(r.dir, 'SL-001', audit);
  save(r);
  return { r, before };
}
test('CI: only the high-risk slices that the new commits closed, and only if the person chose it', (t) => {
  const { r, before } = closedSlice(t);
  assert.deepEqual(closedNow(r.dir, { since: before }), ['SL-001']);
  assert.deepEqual(closedNow(r.dir), ['SL-001'], 'with nothing that says what is new, what the last commit brought');
  r.commit('later', { 'x.md': 'x\n' });
  assert.deepEqual(closedNow(r.dir, { since: r.git('rev-parse', 'HEAD~1').toString().trim() }), []);
  assert.deepEqual(closedNow(r.dir), []);
  const plain = closedSlice(t);
  const { file } = loadProject(plain.r.dir).slices.find((x) => x.data.id === 'SL-001');
  writeFileSync(join(plain.r.dir, file), read(plain.r, file).replace(/^risk:.*\n(?: +.*\n)*/m, ''));
  assert.equal(loadProject(plain.r.dir).slices.find((x) => x.data.id === 'SL-001').data.risk, undefined);
  assert.deepEqual(closedNow(plain.r.dir, { since: plain.before }), [], 'a slice that is not high risk');
  const only = closedSlice(t, 'close');
  assert.deepEqual(closedNow(only.r.dir, { since: only.before }), []);
});

test('CI: it says the score beside the recorded one and the faults nobody noticed, and it only warns', (t) => {
  const { r, before } = closedSlice(t);
  const done = ppc(r.dir, 'mutation', '--closed', '--since', before);
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /SL-001[\s\S]*Score 0\.5 \(it was not measured at the close\)[\s\S]*src\/charge\.js:2/);
  const broken = measureClosed(r.dir, ['SL-001'], () => { throw new Error('the tests already fail'); });
  assert.equal(broken.ok, true);
  assert.match(broken.text, /^Not known[\s\S]*the tests already fail/m);
});

test('CI: the workflow looks first, and installs nothing more without a slice to measure', () => {
  const text = mutationWorkflow({ setup: '      - uses: x\n', install: 'npm ci', byRequest: true });
  assert.match(text, /on:\n {2}pull_request:\n/);
  assert.match(text, /- run: "npm ci"\n {8}if: steps\.closed\.outputs\.slices != ''/);
  assert.match(mutationWorkflow({ setup: '', byRequest: false, main: 'trunk', folder: 'apps/a b' }), /branches: \["trunk"\][\s\S]*'apps\/a b'/);
});

test('CI: a workflow that measures already is seen, and a comment is not one', (t) => {
  const r = project(t);
  r.write({ '.github/workflows/x.yml': '# ppc mutation --closed\n' });
  assert.equal(mutationInCi(r.dir, 'github'), false);
  r.write({ '.github/workflows/x.yml': 'run: ppc mutation --closed\n' });
  assert.equal(mutationInCi(r.dir, 'github'), true);
});

test('after a run that was cut, nothing is measured or checked until the files are back, and it says how', (t) => {
  const r = project(t);
  r.commit('code', { 'src/a.js': 'good\n' });
  const place = join(r.dir, '.git/sddpp/mutating');
  mkdirSync(join(place, 'files/src'), { recursive: true });
  writeFileSync(join(place, 'files/src/a.js'), 'good\n');
  writeFileSync(join(place, 'files.json'), JSON.stringify({ pid: 2 ** 22 + 1, files: [{ path: 'src/a.js', mode: 0o644 }] }));
  writeFileSync(join(r.dir, 'src/a.js'), 'bad\n');
  for (const args of [['mutation', '--files', 'src/a.js'], ['mutation', '--check']]) {
    const done = ppc(r.dir, ...args);
    assert.equal(done.status, 1);
    assert.match(done.stderr, /src\/a\.js.*ppc mutation --restore/);
    assert.doesNotMatch(done.stderr, /at .*\.mjs:\d+/, 'no trace of the program');
  }
  assert.match(ppc(r.dir, 'mutation', '--restore').stdout, /Put back.*src\/a\.js/);
  assert.equal(read(r, 'src/a.js'), 'good\n');
});
