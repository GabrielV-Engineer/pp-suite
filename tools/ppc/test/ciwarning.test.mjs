import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ciWarning } from '../src/install.mjs';
import { sessionContext } from '../src/session.mjs';
import { CLI, repo } from './helpers.mjs';

// docs/enforcement.md, R8: `ppc check-git` runs in a project's CI only when `ppc init --apply` wrote .github/workflows/pp.yml, which it
// does once the CI standard is github. A standard decided after the install left the project with no workflow, and nothing said so.

const ppc = (args, dir) => spawnSync(process.execPath, [CLI, ...args, dir], { encoding: 'utf8' });
function onGithub(t) {
  const r = repo(t);
  const standards = join(r.dir, '.sddpp/standards.yaml');
  r.commit('chore: CI moves to GitHub', { '.sddpp/standards.yaml': readFileSync(standards, 'utf8').replace('choice: local', 'choice: github') });
  return r;
}

test('the CI standard is github and the workflow is missing: ppc next and the session start say so', (t) => {
  const r = onGithub(t);
  assert.match(ciWarning(r.dir), /\.github\/workflows\/pp\.yml.*ppc init --apply/s);
  const json = JSON.parse(ppc(['next', '--json'], r.dir).stdout);
  assert.ok(json.warnings?.some((w) => /pp\.yml/.test(w)), JSON.stringify(json.warnings));
  assert.match(ppc(['next'], r.dir).stdout, /pp\.yml/);
  assert.match(sessionContext(r.dir), /pp\.yml/);
});

test('the same for gitlab and .gitlab-ci.yml', (t) => {
  const r = repo(t);
  const standards = join(r.dir, '.sddpp/standards.yaml');
  r.commit('chore: CI moves to GitLab', { '.sddpp/standards.yaml': readFileSync(standards, 'utf8').replace('choice: local', 'choice: gitlab') });
  assert.match(ciWarning(r.dir), /gitlab.*\.gitlab-ci\.yml.*ppc init --apply/s);
  r.commit('ci: our own pipeline', { '.gitlab-ci.yml': 'build: { script: [make] }\n' });
  assert.match(ciWarning(r.dir), /does not run ppc check-git/, 'a pipeline of the project, which ppc init never overwrites');
  r.commit('ci: ppc in it', { '.gitlab-ci.yml': 'pp: { script: [ppc check-git ., ppc secrets, ppc dependencies] }\n' });
  assert.equal(ciWarning(r.dir), '');
});

test('with the workflow in place, or another CI choice, nothing is said', (t) => {
  const r = onGithub(t);
  r.commit('ci: the workflow', { '.github/workflows/pp.yml': 'name: pp\n', '.github/workflows/pp-security.yml': 'jobs: { a: { steps: [{ run: ppc secrets }, { run: ppc dependencies }] } }\n' });
  assert.equal(ciWarning(r.dir), '');
  assert.equal(ciWarning(repo(t).dir), '');
});
