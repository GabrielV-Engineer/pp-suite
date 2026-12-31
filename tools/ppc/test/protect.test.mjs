import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { missingScans, scannerWorkflow, securityWorkflow } from '../src/cisecurity.mjs';
import { askFor } from '../src/decisions.mjs';
import { askRules, withAskRules } from '../src/destructive.mjs';
import { ciWarning, plan, readPins } from '../src/install.mjs';
import { decideStandard } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { PRE_PUSH } from '../src/scan.mjs';
import { validateModel } from '../src/validate.mjs';
import { SUITE, repo } from './helpers.mjs';

// What `ppc init` writes against harm that cannot be undone (ROADMAP.md, rows 3, 4 and 10): the pre-push hook, the workflow that looks for
// secrets and vulnerable dependencies, and Claude Code's question before a command that destroys.

const pins = readPins(SUITE);
const planOf = (dir) => plan(dir, { suite: SUITE, probe: (cmd, args, opts) => (cmd === 'git' ? spawnSync('git', args, { encoding: 'utf8', ...opts }) : null), nodeVersion: '24.21.0', pathDirs: [] });
const step = (dir, id) => planOf(dir).steps.find((s) => s.id === id);
const check = (dir, id) => planOf(dir).checks.find((c) => c.id === id);
function onCi(t, choice = 'github', opts = {}) {
  const r = repo(t, opts);
  r.commit('chore: the CI', { '.sddpp/standards.yaml': readFileSync(join(r.dir, '.sddpp/standards.yaml'), 'utf8').replace('choice: local', `choice: ${choice}`) });
  return r;
}
const workflow = (r, name, text) => {
  mkdirSync(join(r.top, '.github/workflows'), { recursive: true });
  writeFileSync(join(r.top, '.github/workflows', name), text);
};

test('securityWorkflow: each scanner at one version with its checksum; a secret fails it, a dependency only warns', () => {
  const doc = parse(securityWorkflow({ setup: '      - uses: actions/checkout@v7\n', scanners: pins.scanners }));
  const runs = (job) => doc.jobs[job].steps.map((s) => s.run ?? '').join('\n');
  for (const [job, tool] of [['secrets', 'gitleaks'], ['dependencies', 'osv_scanner']]) {
    assert.ok(runs(job).includes(pins.scanners[tool].linux_x64.sha256));
    assert.match(runs(job), /sha256sum -c/);
  }
  assert.match(runs('secrets'), /ppc\.mjs" secrets --since "\$SINCE" --main "\$MAIN"$/m);
  assert.doesNotMatch(runs('secrets'), /secrets .*\|\|/);
  assert.match(runs('dependencies'), /ppc\.mjs" dependencies .*\|\| echo "::warning/);
  assert.doesNotMatch(runs('secrets'), /\$\{\{/, 'what an event carries reaches the shell only through a variable');
  assert.ok(doc.on.schedule[0].cron, 'a vulnerability can appear with no change to the code');
  assert.match(doc.jobs.secrets.if, /schedule/);
  assert.deepEqual(doc.permissions, { contents: 'read' });
});

test('plan: with the CI standard github it writes the workflow with what is missing, and says so until then', (t) => {
  const r = onCi(t);
  assert.deepEqual(missingScans(r.top, 'github'), ['secrets', 'dependencies']);
  const s = step(r.dir, 'ci-security');
  assert.equal(s.done, false);
  assert.match(s.target, /\.github\/workflows\/pp-security\.yml$/);
  assert.match(s.title, /api\.osv\.dev/, 'it says what leaves the project');
  workflow(r, 'pp.yml', 'name: pp\n');
  assert.match(ciWarning(r.dir), /secrets.*pp-security\.yml/s);
  workflow(r, 'mine.yml', 'jobs: { a: { steps: [{ uses: gitleaks/gitleaks-action@v2 }] } }\n');
  assert.deepEqual(Object.keys(parse(step(r.dir, 'ci-security').content).jobs), ['dependencies']);
  writeFileSync(join(r.top, '.github/dependabot.yml'), 'version: 2\n');
  assert.equal(step(r.dir, 'ci-security').done, true);
  assert.equal(ciWarning(r.dir), '');
});

test('plan: nothing for a project with no CI, and by hand for GitLab', (t) => {
  assert.equal(step(repo(t).dir, 'ci-security'), undefined);
  const r = onCi(t, 'gitlab');
  assert.equal(step(r.dir, 'ci-security'), undefined);
  assert.match(check(r.dir, 'ci-security').fix, /ppc secrets/);
});

test('plan: the pre-push hook, once; a hook of the project stays, and the line to add is said', (t) => {
  const r = repo(t, { inside: 'app' });
  const s = step(r.dir, 'secrets-hook');
  assert.equal(s.target, join(r.top, '.git/hooks/pre-push'));
  assert.equal(s.content, PRE_PUSH);
  assert.equal(s.mode, 0o755);
  writeFileSync(s.target, PRE_PUSH);
  assert.equal(step(r.dir, 'secrets-hook').done, true);
  writeFileSync(s.target, '#!/bin/sh\nmake\n');
  assert.equal(step(r.dir, 'secrets-hook'), undefined);
  assert.match(check(r.dir, 'secrets-hook').fix, /ppc secrets --pre-push "\$1"/);
  r.git('config', 'core.hooksPath', '.husky/_');
  assert.match(check(r.dir, 'secrets-hook').found, /\.husky/);
  r.write({ '../.husky/pre-push': 'ppc secrets --pre-push "$1"\n' });
  assert.equal(check(r.dir, 'secrets-hook'), undefined);
});

test('askRules: only for what the project uses', (t) => {
  const r = repo(t);
  assert.deepEqual(askRules(r.dir), {});
  r.commit('infra', { 'infra/main.tf': 'provider "aws" {}\n', 'compose.yaml': 'services: {}\n' });
  const rules = askRules(r.dir);
  assert.deepEqual(Object.keys(rules), ['terraform', 'docker', 'aws']);
  assert.ok(rules.terraform.includes('Bash(terraform destroy *)'));
  r.commit('k8s', { 'deploy/web.yml': 'apiVersion: apps/v1\nkind: Deployment\n', '.github/workflows/x.yml': 'kind: no\n' });
  assert.ok(askRules(r.dir).kubernetes.includes('Bash(kubectl delete *)'));
});

test('withAskRules: added beside what is there; a tool a person has a rule for already is left as it is', () => {
  const rules = { terraform: ['Bash(terraform destroy *)', 'Bash(tofu destroy *)'], docker: ['Bash(docker volume rm *)'] };
  const text = JSON.stringify({ model: 'x', permissions: { allow: ['Bash(ls *)'], ask: ['Bash(tofu destroy *)'] } });
  const out = JSON.parse(withAskRules(text, rules));
  assert.equal(out.model, 'x');
  assert.deepEqual(out.permissions.allow, ['Bash(ls *)']);
  assert.deepEqual(out.permissions.ask, ['Bash(tofu destroy *)', 'Bash(docker volume rm *)']);
  assert.equal(withAskRules(JSON.stringify(out), rules), JSON.stringify(out));
});

test('plan: the rules are a step of ppc init, which changes nothing by itself', (t) => {
  const r = repo(t);
  assert.equal(step(r.dir, 'ask-destroy'), undefined);
  r.commit('docker', { Dockerfile: 'FROM scratch\n' });
  const s = step(r.dir, 'ask-destroy');
  assert.equal(s.done, false);
  assert.match(s.title, /docker/);
  assert.match(s.merge(''), /docker volume rm/);
  assert.ok(!existsSync(join(r.dir, '.claude/settings.json')));
});

// ── Trivy and Semgrep in the CI (ROADMAP.md, rows 6 and 7) ───────
const turnOn = (r) => decideStandard(r.dir, 'security', { by: 'Ana', codeScanner: 'semgrep' });

test('scannerWorkflow: a pinned scanner writes a SARIF report, says what is new, keeps the report and never fails', () => {
  for (const [id, pinned] of [['trivy', pins.scanners.trivy.linux_x64.sha256], ['semgrep', `semgrep==${pins.scanners.semgrep.version}`]]) {
    const doc = parse(scannerWorkflow(id, { setup: '      - uses: actions/checkout@v7\n', scanners: pins.scanners }));
    const { steps } = Object.values(doc.jobs)[0];
    const runs = steps.map((s) => s.run ?? '').join('\n');
    assert.ok(runs.includes(pinned), id);
    assert.match(runs, /ppc\.mjs" findings --from \S+\.sarif.* --since "\$SINCE" --main "\$MAIN" .*\|\| echo "::warning/);
    assert.doesNotMatch(runs, /\$\{\{/);
    const kept = steps.find((s) => /upload-artifact/.test(s.uses));
    assert.equal(kept.with.name, `pp-${id}`);
    assert.deepEqual(doc.permissions, { contents: 'read' });
  }
  assert.match(scannerWorkflow('semgrep', { setup: '', scanners: pins.scanners }), /--metrics=off/);
});

test('plan: Trivy only for what it reads: images, Terraform and Kubernetes in files, not a compose file alone', (t) => {
  const r = onCi(t);
  r.commit('compose', { 'compose.yaml': 'services: {}\n' });
  assert.equal(step(r.dir, 'ci-trivy'), undefined);
  r.commit('image', { Dockerfile: 'FROM scratch\n' });
  const s = step(r.dir, 'ci-trivy');
  assert.match(s.target, /pp-trivy\.yml$/);
  assert.equal(s.done, false);
  workflow(r, 'pp-trivy.yml', s.content);
  assert.equal(step(r.dir, 'ci-trivy').done, true);
  assert.deepEqual(missingScans(r.top, 'github'), ['secrets', 'dependencies'], 'its own workflow does not look at dependencies');
  assert.equal(step(repo(t).dir, 'ci-trivy'), undefined, 'no CI, no workflow');
});

test('Semgrep: only once a person turned it on, and it stays when security is decided again', (t) => {
  const r = onCi(t);
  assert.equal(step(r.dir, 'ci-semgrep'), undefined);
  const asked = askFor(loadProject(r.dir), 'security', { codeScanner: 'semgrep' });
  assert.match(asked.questions[0].question, /semgrep\.dev/);
  assert.match(asked.questions[0].options[0].label, / — ppc decide-standard security --code-scanner semgrep$/);
  const own = () => loadProject(r.dir).standards.data.standards.find((s) => s.id === 'security');
  const { choice, decided_on } = own();
  turnOn(r);
  assert.deepEqual([own().choice, own().code_scanner, own().decided_on], [choice, 'semgrep', decided_on]);
  assert.equal(askFor(loadProject(r.dir), 'security', { codeScanner: 'semgrep' }), null, 'it is on already');
  assert.match(step(r.dir, 'ci-semgrep').target, /pp-semgrep\.yml$/);
  workflow(r, 'pp.yml', 'name: pp\n');
  decideStandard(r.dir, 'security', { by: 'Ana', adopt: 'strict' });
  assert.equal(own().code_scanner, 'semgrep');
  decideStandard(r.dir, 'security', { by: 'Ana', codeScanner: 'none' });
  assert.equal(own().code_scanner, undefined);
  assert.throws(() => decideStandard(r.dir, 'security', { by: 'Ana', codeScanner: 'other' }), /semgrep/);
  assert.throws(() => decideStandard(r.dir, 'git', { by: 'Ana', codeScanner: 'semgrep' }), /security/);
  assert.deepEqual(validateModel(loadProject(r.dir)).filter((f) => f.severity === 'error'), []);
});

test('Semgrep and Trivy on GitLab are said, to be added by hand', (t) => {
  const r = onCi(t, 'gitlab');
  r.commit('image', { Dockerfile: 'FROM scratch\n' });
  turnOn(r);
  for (const id of ['ci-trivy', 'ci-semgrep']) assert.match(check(r.dir, id).fix, /ppc findings/);
});

test('mutation testing goes to the CI only when a person chose it there, with what the tests need, and never over the project\'s own', (t) => {
  const r = onCi(t);
  assert.equal(step(r.dir, 'ci-mutation'), undefined);
  decideStandard(r.dir, 'mutation', { adopt: 'close', by: 'Ana' });
  assert.equal(step(r.dir, 'ci-mutation'), undefined);
  decideStandard(r.dir, 'mutation', { adopt: 'close-ci', by: 'Ana' });
  const s = step(r.dir, 'ci-mutation');
  assert.match(s.target, /\.github\/workflows\/pp-mutation\.yml$/);
  assert.match(s.content, /mutation --closed --list/);
  assert.match(s.title, /mutation testing/);
  assert.ok(parse(s.content).jobs['pp-mutation'].steps.length > 5);
  assert.doesNotMatch(s.content, /go install/);
  r.commit('go', { 'svc/go.mod': 'module x\n', 'svc/price.go': 'package x\n' });
  assert.match(step(r.dir, 'ci-mutation').content, /go install github\.com\/go-gremlins\/gremlins\/cmd\/gremlins@v\d/, 'a tool that is no dependency of the project is installed too');
  workflow(r, 'pp.yml', 'name: pp\n');
  workflow(r, 'pp-security.yml', 'run: gitleaks\nrun2: osv-scanner\n');
  assert.match(ciWarning(r.dir), /repeat mutation testing.*pp-mutation\.yml/);
  workflow(r, 'pp-mutation.yml', s.content);
  assert.equal(ciWarning(r.dir), '');
  assert.equal(step(r.dir, 'ci-mutation').done, true);
});
