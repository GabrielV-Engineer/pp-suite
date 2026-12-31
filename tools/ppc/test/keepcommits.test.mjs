import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { validateModel } from '../src/validate.mjs';
import { ciWarning, ciWorkflow, gitlabPipeline } from '../src/install.mjs';
import { decideStandard, finish, keepCommits, LifecycleError, start } from '../src/lifecycle.mjs';
import { CLI, lines, repo } from './helpers.mjs';

// A squash merge leaves the commits an audit names out of the main branch: they are still there in the clone that squashed them, and C01
// reports every one in a fresh clone. For a team that squashes, `ppc finish` keeps them under refs/pp/<slice>, which is pushed and fetched.

const REF = 'refs/pp/SL-001';
const errors = (dir) => {
  const model = loadProject(dir);
  return [...validateModel(model), ...checkGit(model, dir)].filter((f) => f.severity === 'error');
};
const setStandard = (dir, id, choice) => decideStandard(dir, id, { adopt: choice, by: 'owner', today: '2026-12-28' });

/** SL-001 built and closed on its branch, with the git standard `choice`; `origin` is a bare repository beside it. */
function closed(t, choice) {
  const r = repo(t);
  const origin = mkdtempSync(join(tmpdir(), 'ppc-origin-'));
  t.after(() => rmSync(origin, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  r.git('remote', 'add', 'origin', `file://${origin}`);
  const file = join(r.dir, '.architect/blueprint.yaml');
  if (!/^default_mode:/m.test(readFileSync(file, 'utf8'))) writeFileSync(file, `${readFileSync(file, 'utf8')}\ndefault_mode: light\n`);
  setStandard(r.dir, 'git', choice);
  r.commit('chore: settings', {});
  start(r.dir, 'SL-001');
  r.git('switch', '-q', '-c', 'slice/SL-001');
  const commits = ['a', 'b'].map((n) => {
    const files = { [`backend/src/${n}.ts`]: lines(3), [`tests/${n}.test.ts`]: lines(2) };
    r.write(files);
    r.git('add', '--', ...Object.keys(files));
    r.git('commit', '-q', '-m', `build(SL-001): ${n}`);
    return { sha: r.git('rev-parse', 'HEAD'), kind: 'build' };
  });
  const result = finish(r.dir, 'SL-001', { commits, tests_added: 2, decisions: [], debt_created: [], deviations: [] });
  r.commit('chore(SL-001): close slice', {});
  return { ...r, commits, result };
}
/** What a squash merge on the host does, seen from this clone: one commit on main with the whole branch. */
function squash(r) {
  r.git('switch', '-q', 'main');
  r.git('merge', '-q', '--squash', 'slice/SL-001');
  r.git('commit', '-q', '-m', 'merge(SL-001): skeleton (#1)');
}
function cloneOf(t, r) {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-clone-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['clone', '-q', r.git('remote', 'get-url', 'origin'), dir]);
  return dir;
}

test('squash: the audited commits are kept under refs/pp, and a fresh clone that fetches them passes', (t) => {
  const r = closed(t, 'branch-per-slice-squash');
  assert.equal(r.git('rev-parse', REF), r.commits[1].sha);
  assert.match(r.result.merge, /git push origin slice\/SL-001 refs\/pp\/SL-001/);
  assert.match(r.result.merge, /merge\(SL-001\): /, 'a squash titled build(SL-…) would be code outside the audit (C10)');
  squash(r);
  r.git('push', '-q', 'origin', 'main', REF);

  const clone = cloneOf(t, r);
  const missing = errors(clone);
  assert.deepEqual([...new Set(missing.map((f) => f.rule))], ['C01'], 'a plain clone does not bring the refs');
  assert.match(missing[0].message, /git fetch origin 'refs\/pp\/\*:refs\/pp\/\*'/);
  execFileSync('git', ['fetch', '-q', 'origin', 'refs/pp/*:refs/pp/*'], { cwd: clone });
  assert.deepEqual(errors(clone), []);
});

test('squash: the kept commits are still checked, not only found', (t) => {
  const r = closed(t, 'branch-per-slice-squash');
  squash(r);
  const path = join(r.dir, loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/production_lines: 6\b/, 'production_lines: 1'));
  assert.ok(errors(r.dir).some((f) => f.rule === 'C04'));
});

test('without the squash choice no ref is written; ppc keep writes it for a slice that was squashed all the same', (t) => {
  const r = closed(t, 'branch-per-slice');
  assert.equal(r.git('for-each-ref', 'refs/pp'), '');
  squash(r);
  const out = spawnSync(process.execPath, [CLI, 'keep', 'SL-001', r.dir], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /git push origin refs\/pp\/SL-001/);
  assert.equal(r.git('rev-parse', REF), r.commits[1].sha);
});

test('ppc keep refuses a slice that is not closed, and one whose commits are gone from this clone', (t) => {
  const fails = (fn, pattern) => assert.throws(fn, (e) => e instanceof LifecycleError && pattern.test(e.message));
  const r = closed(t, 'branch-per-slice');
  fails(() => keepCommits(r.dir, 'SL-002'), /no audit/);
  fails(() => keepCommits(r.dir, 'SL-999'), /unknown slice/);
  squash(r);
  r.git('push', '-q', 'origin', 'main');
  fails(() => keepCommits(cloneOf(t, r), 'SL-001'), /not in this clone/);
});

test('CI: the workflows fetch the kept commits before check-git, and a project without any does not fail there', (t) => {
  const args = { repository: 'someone/pp-suite', ref: 'a'.repeat(40), node: '24' };
  const fetched = /git fetch --quiet origin '\+refs\/pp\/\*:refs\/pp\/\*'/;
  const runs = Object.values(parseYaml(ciWorkflow(args)).jobs)[0].steps.map((s) => s.run ?? '');
  const script = parseYaml(gitlabPipeline(args)).pp.script;
  for (const list of [runs, script]) {
    const fetch = list.findIndex((x) => fetched.test(x));
    assert.ok(fetch >= 0 && fetch < list.findIndex((x) => /check-git/.test(x)));
  }
  const r = closed(t, 'branch-per-slice');
  execFileSync('sh', ['-c', fetched.exec(runs.join('\n'))[0]], { cwd: r.dir });
});

test('CI: a workflow from before does not fetch them, and with the squash choice ppc says so', (t) => {
  const r = repo(t);
  setStandard(r.dir, 'ci', 'github');
  r.write({ '.github/workflows/pp.yml': 'name: pp\njobs: { pp: { steps: [{ run: ppc check-git . }] } }\n', '.github/workflows/pp-security.yml': 'jobs: { a: { steps: [{ run: ppc secrets }, { run: ppc dependencies }] } }\n' });
  assert.equal(ciWarning(r.dir), '');
  setStandard(r.dir, 'git', 'branch-per-slice-squash');
  assert.match(ciWarning(r.dir), /refs\/pp/);
  r.write({ '.github/workflows/pp.yml': ciWorkflow({ repository: 'someone/pp-suite', ref: 'a'.repeat(40), node: '24' }) });
  assert.equal(ciWarning(r.dir), '');
});
