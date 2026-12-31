import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { testsInCi, testsWorkflow } from '../src/citests.mjs';
import { ciWarning } from '../src/install.mjs';
import { setPace } from '../src/lifecycle.mjs';
import { CLI, repo } from './helpers.mjs';

// The CI file `ppc init` writes checks the design and the audits, so green said nothing about the project's tests (docs/operations.md).
// The command a person recorded (ppc ask test) runs in a workflow of its own: pp.yml is never overwritten, and older projects have one.

const FILE = '.github/workflows/pp-tests.yml';
function project(t, { choice = 'github', test: command = 'npm test', files = {}, inside } = {}) {
  const r = repo(t, { inside });
  const standards = join(r.dir, '.sddpp/standards.yaml');
  if (command) setPace(r.dir, [], { by: 'Ana', test: command });
  r.commit('chore: the CI', { '.sddpp/standards.yaml': readFileSync(standards, 'utf8').replace('choice: local', `choice: ${choice}`), 'package-lock.json': '{}\n', ...files });
  return r;
}
const own = (r, name, text) => {
  mkdirSync(join(r.top, '.github/workflows'), { recursive: true });
  writeFileSync(join(r.top, '.github/workflows', name), text);
};
const runs = (text) => Object.values(parse(text).jobs)[0].steps.map((s) => s.run).filter(Boolean);

test('testsWorkflow: installs what the lock file names, then runs the command, and can only read', () => {
  const text = testsWorkflow({ install: 'npm ci', test: 'npm test', node: '24' });
  assert.deepEqual(runs(text), ['npm ci', 'npm test']);
  assert.deepEqual(parse(text).permissions, { contents: 'read' });
  assert.ok(Object.values(parse(text).jobs)[0]['timeout-minutes'] > 0);
  assert.match(text, /never overwrites/);
});

test('testsWorkflow: the tools a runner lacks are installed, a folder is the working directory, and any command is valid YAML', () => {
  assert.match(runs(testsWorkflow({ install: 'uv sync --frozen', test: 'uv run pytest', node: '24' }))[0], /pipx install uv/);
  assert.match(runs(testsWorkflow({ install: 'pnpm install --frozen-lockfile', test: 'pnpm test', node: '24' }))[0], /corepack enable/);
  assert.deepEqual(runs(testsWorkflow({ install: null, test: 'make test: all # quick', node: '24' })), ['make test: all # quick']);
  assert.equal(parse(testsWorkflow({ install: null, test: 'x y', node: '24', folder: 'apps/web' })).defaults.run['working-directory'], 'apps/web');
});

test('testsInCi: missing with the command and the CI standard; nothing without one of them', (t) => {
  const r = project(t);
  assert.equal(testsInCi(r.dir, 'github').state, 'missing');
  assert.equal(testsInCi(r.dir, 'github').target, join(r.dir, FILE));
  assert.equal(testsInCi(project(t, { test: null }).dir, 'github'), null);
  assert.equal(testsInCi(r.dir, 'local'), null);
});

test('testsInCi: a workflow of the project that runs tests is enough, and one that only names pp-suite is not', (t) => {
  const r = project(t);
  own(r, 'pp.yml', 'name: pp\n# the tests are elsewhere\njobs: {}\n');
  assert.equal(testsInCi(r.dir, 'github').state, 'missing');
  own(r, 'build.yml', 'jobs: { a: { steps: [{ run: npx vitest run }] } }\n');
  assert.equal(testsInCi(r.dir, 'github').state, 'there');
});

test('a project that is a folder of its repository has the file at the top, with its own name', (t) => {
  const r = project(t, { inside: 'app' });
  assert.equal(testsInCi(r.dir, 'github').target, join(r.top, '.github/workflows/pp-app-tests.yml'));
});

test('gitlab: nothing is written, and the lines to add are said', (t) => {
  const r = project(t, { choice: 'gitlab' });
  const found = testsInCi(r.dir, 'gitlab');
  assert.equal(found.state, 'by-hand');
  assert.match(found.fix, /npm ci && npm test/);
  r.commit('ci: tests', { '.gitlab-ci.yml': 'pp: { script: [ppc check-git .] }\ntest: { script: [npm test] }\n' });
  assert.equal(testsInCi(r.dir, 'gitlab').state, 'there');
});

test('ppc next and the session start say that the tests do not run in CI, once pp.yml is there', (t) => {
  const r = project(t);
  own(r, 'pp.yml', 'name: pp\n');
  own(r, 'pp-security.yml', 'jobs: { a: { steps: [{ run: ppc secrets }, { run: ppc dependencies }] } }\n');
  assert.match(ciWarning(r.dir), /ppc init --apply.*pp-tests\.yml/s);
  own(r, 'pp-tests.yml', testsWorkflow({ install: 'npm ci', test: 'npm test', node: '24' }));
  assert.equal(ciWarning(r.dir), '');
});

test('ppc init shows it, and writes nothing without --apply', (t) => {
  const r = project(t);
  const out = spawnSync('node', [CLI, 'init', r.dir], { encoding: 'utf8' });
  assert.match(out.stdout, /pp-tests\.yml/);
  assert.ok(!existsSync(join(r.dir, FILE)));
});
