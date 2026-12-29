import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyChange, decideChange, openChange } from '../src/changes.mjs';
import { writeConstitution } from '../src/constitution.mjs';
import { filesOf } from '../src/fileindex.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { approveRed, finish, start } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { sliceProductionFiles } from '../src/mutation.mjs';
import { nextFacts } from '../src/session.mjs';
import { validateModel } from '../src/validate.mjs';
import { lines, repo } from './helpers.mjs';

// A project may test in files that pp-suite does not know by name (`e2e/login.cy.ts`, `features/login.feature`). They used to count as
// production code: they spent the budget, the slice looked untested, and the lock let them be edited. `test_paths` declares them.

const GUARD = fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/scripts/python/guard.py', import.meta.url));
const BLUEPRINT = '.architect/blueprint.yaml';
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const active = (dir) => JSON.parse(read(dir, '.sddpp/active.json'));
const errorsOf = (dir) => validateModel(loadProject(dir)).filter((f) => f.severity === 'error');
const guard = (dir, tool_name, tool_input) =>
  spawnSync('python3', ['-I', GUARD], { input: JSON.stringify({ tool_name, cwd: dir, tool_input }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } }).status;

function project(t, { declare = true, mode = 'light', policy = 'required' } = {}) {
  const r = repo(t);
  const extra = `default_mode: ${mode}\ntest_policy: ${policy}\n${declare ? 'test_paths: ["e2e/**", "features/*.feature"]\n' : ''}budgets:`;
  r.write({ [BLUEPRINT]: read(r.dir, BLUEPRINT).replace(/^test_policy: .*\n/m, '').replace('budgets:', extra) });
  r.git('add', '-A');
  r.git('commit', '-q', '-m', 'the design');
  return r;
}
const E2E = { 'e2e/health.cy.ts': lines(30), 'features/health.feature': lines(7) };

test('the blueprint accepts test_paths, and refuses anything but a list of non-empty strings', (t) => {
  const r = project(t);
  assert.deepEqual(errorsOf(r.dir), []);
  for (const bad of ['"e2e/**"', '[""]', '[a, a]']) {
    r.write({ [BLUEPRINT]: read(r.dir, BLUEPRINT).replace(/^test_paths: .*/m, `test_paths: ${bad}`) });
    assert.ok(errorsOf(r.dir).some((f) => f.rule === 'SCHEMA'), bad);
  }
});

test('a slice tested only in declared files closes under `required`, with those lines counted as tests, and check-git agrees', (t) => {
  const r = project(t);
  start(r.dir, 'SL-001');
  const sha = r.commit('build(SL-001): health', { 'src/health.js': lines(5), ...E2E });
  assert.deepEqual([...nextFacts(r.dir, loadProject(r.dir)).buildsWithoutTests], [], 'ppc next sees the tests');
  const result = finish(r.dir, 'SL-001', { commits: [{ sha, kind: 'build' }], tests_added: 1 });
  assert.equal(result.production_lines, 5);
  assert.equal(result.test_lines, 37);
  assert.deepEqual(checkGit(loadProject(r.dir), r.dir).filter((f) => f.severity !== 'warning'), []);
});

test('without the declaration the same slice looks untested and its tests spend the budget, as before', (t) => {
  const r = project(t, { declare: false });
  start(r.dir, 'SL-001');
  const sha = r.commit('build(SL-001): health', { 'src/health.js': lines(5), ...E2E });
  assert.deepEqual([...nextFacts(r.dir, loadProject(r.dir)).buildsWithoutTests], ['SL-001']);
  assert.throws(() => finish(r.dir, 'SL-001', { commits: [{ sha, kind: 'build' }], tests_added: 1 }), /test/);
});

test('declared tests are not mutation targets nor existing code to reuse', (t) => {
  const r = project(t);
  const sha = r.commit('build(SL-001): health', { 'src/health.js': lines(5), 'e2e/run.js': lines(5) });
  assert.deepEqual(sliceProductionFiles(r.dir, [{ sha }], [], ['e2e/**']), ['src/health.js']);
  r.write({ [BLUEPRINT]: read(r.dir, BLUEPRINT).replace(/paths: \["src\/\*\*"\]/, 'paths: ["src/**", "e2e/**"]') });
  const files = filesOf(r.dir, loadProject(r.dir), ['backend']).map((f) => f.file);
  assert.ok(files.includes('src/health.js') && !files.includes('e2e/run.js'), files.join(' '));
});

test('strict cycle: the red commit may hold declared tests alone, and the guard locks them once approved', (t) => {
  const r = project(t, { mode: 'strict' });
  start(r.dir, 'SL-001');
  assert.deepEqual(active(r.dir).test_paths, ['e2e/**', 'features/*.feature'], 'ppc hands the globs to the guard, which reads no YAML');
  assert.equal(guard(r.dir, 'Write', { file_path: join(r.dir, 'e2e/health.cy.ts'), content: 'x' }), 0, 'open in red');
  const red = r.commit('red(SL-001): the tests', E2E);
  approveRed(r.dir, 'reviewer');
  for (const file of ['e2e/health.cy.ts', join(r.dir, 'e2e/health.cy.ts'), './features/health.feature']) assert.equal(guard(r.dir, 'Edit', { file_path: file, old_string: 'a', new_string: 'b' }), 2, file);
  for (const command of ['rm e2e/health.cy.ts', `sed -i s/a/b/ ${join(r.dir, 'e2e/health.cy.ts')}`, 'echo x > ./features/health.feature']) assert.equal(guard(r.dir, 'Bash', { command }), 2, command);
  assert.equal(guard(r.dir, 'Edit', { file_path: 'src/health.js', old_string: 'a', new_string: 'b' }), 0);
  assert.equal(guard(r.dir, 'Bash', { command: 'cat e2e/health.cy.ts' }), 0, 'reading stays free');
  const green = r.commit('green(SL-001): health', { 'src/health.js': lines(5) });
  const model = loadProject(r.dir);
  assert.deepEqual(checkGit(model, r.dir), []);
  finish(r.dir, 'SL-001', { commits: [{ sha: red, kind: 'red' }, { sha: green, kind: 'green' }], tests_added: 1 });
  assert.deepEqual(active(r.dir), { slice: null, phase: null });
});

test('a declared test changed after its approval is found by check-git (C06)', (t) => {
  const r = project(t, { mode: 'strict' });
  start(r.dir, 'SL-001');
  const red = r.commit('red(SL-001): the tests', E2E);
  approveRed(r.dir, 'reviewer');
  const green = r.commit('green(SL-001): health', { 'src/health.js': lines(5) });
  r.commit('chore: tidy', { 'e2e/health.cy.ts': lines(2) });
  assert.throws(() => finish(r.dir, 'SL-001', { commits: [{ sha: red, kind: 'red' }, { sha: green, kind: 'green' }], tests_added: 1 }), /C06/);
});

test('a change request that declares test_paths while a slice is open reaches the guard when it is applied', (t) => {
  const r = project(t, { declare: false, mode: 'strict' });
  start(r.dir, 'SL-001');
  r.commit('red(SL-001): the tests', { 'tests/health.test.js': lines(3) });
  approveRed(r.dir, 'reviewer');
  assert.equal(active(r.dir).test_paths, undefined, 'nothing declared, nothing written');
  const { change } = openChange(r.dir, { slice: 'SL-001', title: 'Declare the e2e tests', problem: 'The e2e tests count as production code', proposal: 'Add test_paths for the e2e folder', components: ['backend'] });
  decideChange(r.dir, change, { decision: 'accept', by: 'reviewer' });
  const bp = read(r.dir, BLUEPRINT);
  r.write({ [BLUEPRINT]: bp.replace(/^revision: (\d+)/m, (_, n) => `revision: ${Number(n) + 1}`).replace('budgets:', 'test_paths: ["e2e/**"]\nbudgets:') });
  writeConstitution(r.dir);
  applyChange(r.dir, change);
  assert.deepEqual(active(r.dir), { slice: 'SL-001', phase: 'green', test_paths: ['e2e/**'] });
  assert.equal(guard(r.dir, 'Write', { file_path: 'e2e/a.ts', content: 'x' }), 2);
});
