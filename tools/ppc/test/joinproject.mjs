import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { checkGit } from '../src/gitcheck.mjs';
import { approveSlice, finish, start } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';

// A project with closed slices in folders of their own, for the tests of `ppc parallel finish`: real worktrees and real closes.

export const ppc = (dir, ...args) => spawnSync('node', [CLI, ...args], { cwd: dir, encoding: 'utf8' });
export const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const put = (dir, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
export const errors = (dir) => {
  const model = loadProject(dir);
  return [...validateModel(model), ...checkGit(model, dir)].filter((f) => f.severity === 'error');
};

/** The example in the light cycle with SL-003, SL-004 and SL-006 free, in the assisted pace. `test.sh` is the project's suite. `inside`: as in `repo`. */
export function project(t, { ids = ['SL-003'], suite = 'exit 0', standards, files = {}, mode = 'light', inside } = {}) {
  const r = repo(t, { inside });
  const within = relative(r.top, r.dir);
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-fin-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, 'app', within);
  renameSync(r.top, join(base, 'app'));
  appendFileSync(join(dir, '.architect/blueprint.yaml'), `\ndefault_mode: ${mode}\n`);
  const slices = join(dir, '.sddpp/slices');
  const free = { 'SL-003': '[frontend]', 'SL-004': '[backend]', 'SL-006': '[database]' };
  for (const f of readdirSync(slices)) {
    const c = free[f.slice(0, 6)];
    if (c) writeFileSync(join(slices, f), readFileSync(join(slices, f), 'utf8').replace(/^components: .*$/m, `components: ${c}`).replace(/^depends_on: .*$/m, 'depends_on: []'));
  }
  put(dir, {
    '.sddpp/parallel.yaml': 'pace: assisted\ninstall: false\nprepare: false\ntest: sh test.sh\ndecided_by: Owner\ndecided_on: 2026-12-30\n',
    '.sddpp/active.json': '{"slice":null,"phase":null}\n',
    '.gitignore': '.sddpp/answers.jsonl\n.sddpp/uses.jsonl\n.sddpp/ui-checks/**/*.png\nnode_modules/\nlocal.db\n.env\n',
    'test.sh': `${suite}\n`,
    ...files,
    ...(standards ? { '.sddpp/standards.yaml': standards } : {}),
  });
  ppc(dir, 'constitution');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'plan');
  const folder = (id) => join(base, `app-${id}`, within);
  if (ids) {
    const made = ppc(dir, 'parallel', 'start', ...ids);
    assert.equal(made.status, 0, made.stderr);
  } else {
    // no folder yet, and SL-001, which touches every component and would go alone, waits for another
    const [f] = readdirSync(slices).filter((n) => n.startsWith('SL-001'));
    writeFileSync(join(slices, f), readFileSync(join(slices, f), 'utf8').replace(/^status: ready$/m, 'status: dropped'));
    // and so does the change of the design that SL-004 waits for
    const no = ppc(dir, 'decide-change', 'CR-0001', '--reject', '--reason', 'not in these tests', '--by', 'Owner');
    assert.equal(no.status, 0, no.stderr);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'out');
  }
  return { dir, base, folder };
}
/**
 * Build and close a slice in its folder, as /pp-build and /pp-audit do. `ppc finish` runs the suite too, but these tests are about the run
 * at the join, and many suites here fail or change something on purpose: the close takes it as passed unless `runTests` asks for it.
 */
export function close(dir, id, files, { approved = false, started = false, runTests = false, debts = [] } = {}) {
  if (!approved && !started) approveSlice(dir, id, 'owner');
  if (!started) start(dir, id);
  put(dir, files);
  git(dir, 'add', '--', ...Object.keys(files));
  git(dir, 'commit', '-qm', `build(${id}): code`);
  const suiteRunner = runTests ? undefined : (_folder, command) => ({ suite: { command, passed: true, seconds: 0 }, failure: null });
  const done = finish(dir, id, { commits: [{ sha: git(dir, 'rev-parse', 'HEAD'), kind: 'build' }], tests_added: 1, decisions: [], debt_created: debts, deviations: [] }, { suiteRunner });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', `chore(${id}): close slice`);
  return done;
}
export const code = (id) => ({ [`${id === 'SL-003' ? 'public' : 'src'}/${id}.ts`]: `${id}\n`, [`tests/${id}.test.ts`]: `${id}\n` });
export const head = (dir) => git(dir, 'rev-parse', 'main');

/** Run it, and check that it refused with nothing changed: the main branch, the slice's branch, the folder and what is in it. */
export function refused(p, id, message, { sameBranch = true } = {}) {
  const f = p.folder(id);
  const before = [head(p.dir), git(p.dir, 'rev-parse', `slice/${id}`), git(f, 'status', '--porcelain'), git(p.dir, 'status', '--porcelain')];
  const r = ppc(p.dir, 'parallel', 'finish', id);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, message);
  assert.equal(head(p.dir), before[0], 'main did not move');
  if (sameBranch) assert.equal(git(p.dir, 'rev-parse', `slice/${id}`), before[1]);
  assert.equal(git(f, 'status', '--porcelain'), before[2]);
  assert.equal(git(p.dir, 'status', '--porcelain'), before[3]);
  assert.equal(git(f, 'branch', '--show-current'), `slice/${id}`);
  return r;
}
