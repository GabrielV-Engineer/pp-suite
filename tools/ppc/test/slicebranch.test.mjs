import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { validateModel } from '../src/validate.mjs';
import { nextSteps } from '../src/next.mjs';
import { recommend, STANDARDS } from '../src/standards.mjs';
import { sealBroken } from '../src/seal.mjs';
import { approveSlice, decideStandard, finish, start } from '../src/lifecycle.mjs';
import { CLI, EXAMPLE, lines, repo } from './helpers.mjs';

// The first real project: 344 of its 520 commits held no code, 256 of them right after another that held none either. Two answers: a
// branch per slice, so the main branch reads one line per slice, and one commit for the records of a slice, at its close.

const SUITE = fileURLToPath(new URL('../../../', import.meta.url));
const errors = (dir) => {
  const model = loadProject(dir);
  return [...validateModel(model), ...checkGit(model, dir)].filter((f) => f.severity === 'error');
};
const audit = (commits) => ({ commits, tests_added: 1, decisions: [], debt_created: [], deviations: [] });

/** The example with SL-001 (light, no screens) approved in the working tree and the git standard set to `choice`. */
function project(t, choice) {
  const r = repo(t);
  const file = join(r.dir, '.architect/blueprint.yaml');
  if (!/^default_mode:/m.test(readFileSync(file, 'utf8'))) writeFileSync(file, `${readFileSync(file, 'utf8')}\ndefault_mode: light\n`);
  if (choice) decideStandard(r.dir, 'git', { adopt: choice, by: 'owner', today: '2026-12-28' });
  if (r.git('status', '--porcelain')) r.commit('chore: settings', {});
  return r;
}
/** Two code commits on the current branch, without the records. */
function build(r, id) {
  const shas = [];
  for (const [i, files] of [[1, { 'backend/src/a.ts': lines(5), 'tests/a.test.ts': lines(4) }], [2, { 'backend/src/b.ts': lines(3) }]]) {
    r.write(files);
    r.git('add', '--', ...Object.keys(files));
    r.git('commit', '-q', '-m', `build(${id}): step ${i}`);
    shas.push({ sha: r.git('rev-parse', 'HEAD'), kind: 'build' });
  }
  return shas;
}

test('the git standard: a branch per slice is recommended once there is a remote, and trunk without one', () => {
  const bp = loadProject(EXAMPLE).blueprint.data;
  assert.equal(recommend(bp, { gitRemote: null }).git.choice, 'trunk');
  for (const gitRemote of ['git@github.com:someone/app.git', 'https://gitlab.com/team/app.git', 'ssh://box/app.git']) {
    const { git } = recommend(bp, { gitRemote });
    assert.equal(git.choice, 'branch-per-slice', gitRemote);
    assert.match(git.why, /one line per slice/);
  }
});

test('the git standard: both branch choices ask for a merge commit, since a fast-forward puts every commit on the main branch', () => {
  const { choices } = STANDARDS.find((s) => s.id === 'git');
  for (const id of ['branch-per-slice', 'branch-per-slice-pr']) {
    assert.match(choices[id], /merge commit/, id);
    assert.doesNotMatch(choices[id], /or a fast-forward/, id);
  }
  assert.match(choices['branch-per-slice'], /git log --first-parent/);
});

test('start and finish say which branch to use and how it comes back, only when the standard asks for one', (t) => {
  const trunk = project(t);
  assert.equal(start(trunk.dir, 'SL-001').branch, undefined);
  const closed = finish(trunk.dir, 'SL-001', audit(build(trunk, 'SL-001')));
  assert.equal(closed.merge, undefined);
  assert.match(closed.commit, /chore\(SL-001\): close slice/);

  const local = project(t, 'branch-per-slice');
  assert.match(start(local.dir, 'SL-001').branch, /git switch -c slice\/SL-001/);
  local.git('switch', '-q', '-c', 'slice/SL-001');
  assert.match(finish(local.dir, 'SL-001', audit(build(local, 'SL-001'))).merge, /git merge --no-ff slice\/SL-001 -m "merge\(SL-001\): /);

  const pr = project(t, 'branch-per-slice-pr');
  start(pr.dir, 'SL-001');
  pr.git('switch', '-q', '-c', 'slice/SL-001');
  const { merge } = finish(pr.dir, 'SL-001', audit(build(pr, 'SL-001')));
  assert.match(merge, /pull request/);
  assert.match(merge, /merge commit/);
  assert.match(merge, /next slice/i, 'main does not know the slice is closed until the pull request is merged');
});

test('start names no branch to create when the session is already on it (a worktree of the slice)', (t) => {
  const r = project(t, 'branch-per-slice');
  r.git('switch', '-q', '-c', 'slice/SL-001');
  assert.equal(start(r.dir, 'SL-001').branch, undefined);
});

test('a title with quotes or a dollar cannot break the merge command out of its message', (t) => {
  const r = project(t, 'branch-per-slice');
  const file = loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').file;
  const path = join(r.dir, file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/^title: .*$/m, `title: 'a "b" $(touch owned) \`touch owned\` \\ c'`));
  r.commit('chore: title', {});
  start(r.dir, 'SL-001');
  r.git('switch', '-q', '-c', 'slice/SL-001');
  const { merge } = finish(r.dir, 'SL-001', audit(build(r, 'SL-001')));
  r.commit('chore(SL-001): close slice', {});
  r.git('switch', '-q', 'main');
  const command = /git merge --no-ff .*"/.exec(merge)[0];
  execFileSync('sh', ['-c', command], { cwd: r.dir, stdio: 'ignore' });
  assert.ok(!existsSync(join(r.dir, 'owned')));
  assert.match(r.git('log', '-1', '--format=%s'), /^merge\(SL-001\): a /);
});

test('a slice from its approval to main: one commit of records, one line on main, and a fresh clone passes', (t) => {
  const r = project(t, 'branch-per-slice');
  // approved again here, so that an approval too waits in the working tree for the close
  const path = join(r.dir, loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/^status: ready$/m, 'status: planned').replace(/^approved_(by|on|at): .*\n/gm, ''));
  r.commit('chore(plan): the slices', {});
  const base = r.git('rev-parse', 'HEAD');

  approveSlice(r.dir, 'SL-001', 'owner');
  start(r.dir, 'SL-001');
  r.git('switch', '-q', '-c', 'slice/SL-001');
  assert.ok(!sealBroken(r.dir), 'the state came along to the branch');
  finish(r.dir, 'SL-001', audit(build(r, 'SL-001')));
  r.commit('chore(SL-001): close slice', {});
  r.git('switch', '-q', 'main');
  r.git('merge', '-q', '--no-ff', 'slice/SL-001', '-m', 'merge(SL-001): skeleton');
  assert.ok(!sealBroken(r.dir), 'and back to main');

  const subjects = r.git('log', '--format=%s', `${base}..HEAD`).split('\n');
  assert.equal(subjects.filter((s) => !/^(build|merge)\(/.test(s)).length, 1, subjects.join(' | '));
  assert.deepEqual(r.git('log', '--first-parent', '--format=%s', `${base}..HEAD`).split('\n'), ['merge(SL-001): skeleton']);

  const clone = mkdtempSync(join(tmpdir(), 'ppc-clone-'));
  t.after(() => rmSync(clone, { recursive: true, force: true }));
  execFileSync('git', ['clone', '-q', `file://${r.dir}`, clone]);
  assert.deepEqual(errors(clone), []);
});

test('suggest: /clear also follows a close that was merged, by hand or by a pull request', () => {
  const m = loadProject(EXAMPLE);
  Object.assign(m.slices.find((s) => s.data.id === 'SL-001').data, { status: 'done', approved_by: 'reviewer' });
  for (const subject of ['merge(SL-001): the skeleton', "Merge branch 'slice/SL-001'", 'Merge pull request #7 from someone/slice/SL-001']) {
    assert.deepEqual(nextSteps(m, [subject]).suggest.map((s) => s.command), ['/clear'], subject);
  }
  assert.deepEqual(nextSteps(m, ['Merge pull request #7 from someone/other']).suggest, []);
});

test('the skills keep the records for the close: no commit per approval, and the close is committed after the debt is decided', () => {
  const read = (file) => readFileSync(join(SUITE, file), 'utf8');
  const shared = read('sdd-pp/shared/when-the-person-decides.md');
  assert.match(shared, /no commit of its own/);
  const audited = read('sdd-pp/extension/sddpp-cycle/commands/audit.md');
  const steps = audited.slice(audited.indexOf('\n## Steps'));
  const at = (pattern) => {
    const i = steps.search(pattern);
    assert.ok(i >= 0, `${pattern} is in the audit's steps`);
    return i;
  };
  assert.ok(at(/Run `ppc finish <id>/) < at(/put each proposed debt entry to them/) && at(/put each proposed debt entry to them/) < at(/chore\(<id>\): close slice/));
  assert.match(steps, /Screenshots stay out of git/);
  assert.match(read('sdd-pp/skills/pp/SKILL.md'), /no commit of its own/);
  for (const name of ['build', 'red']) assert.match(read(`sdd-pp/extension/sddpp-cycle/commands/${name}.md`), /`branch`/, `${name} follows the branch ppc start names`);
});

test('ppc start prints the branch', (t) => {
  const r = project(t, 'branch-per-slice');
  const out = spawnSync(process.execPath, [CLI, 'start', 'SL-001', r.dir], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.match(JSON.parse(out.stdout).branch, /slice\/SL-001/);
});
