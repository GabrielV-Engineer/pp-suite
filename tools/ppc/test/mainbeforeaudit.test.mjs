import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nextDebtId } from '../src/debtfile.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { approveSlice, finish, start, stop } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-03: a slice closed first and joined later left a conflict in debt.yaml, and a test the two slices broke
// together belonged to neither. The main branch comes in before the audit (a strict slice's: strictwithmain.test.mjs).

const DEBT = '.sddpp/debt.yaml';
const errors = (dir) => {
  const model = loadProject(dir);
  return [...validateModel(model), ...checkGit(model, dir)].filter((f) => f.severity === 'error');
};

/** The example, light, with SL-001 and SL-002 approved and free to go side by side, and a second worktree. */
function sideBySide(t, { closedBefore = true } = {}) {
  const r = repo(t);
  const edit = (path, change) => writeFileSync(join(r.dir, path), change(readFileSync(join(r.dir, path), 'utf8')));
  edit('.architect/blueprint.yaml', (s) => (/^default_mode:/m.test(s) ? s : `${s}\ndefault_mode: light\n`));
  edit(loadProject(r.dir).slices.find((s) => s.data.id === 'SL-002').file, (s) => s.replace(/^depends_on: .*\n/m, ''));
  if (loadProject(r.dir).slices.find((s) => s.data.id === 'SL-002').data.status === 'planned') approveSlice(r.dir, 'SL-002', 'owner');
  r.commit('chore: settings', {});
  if (closedBefore) {
    // from its first close on, a project has .sddpp/active.json in git, with no slice in it
    start(r.dir, 'SL-001');
    stop(r.dir, 'SL-001');
    r.commit('chore: records', {});
  }
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const second = join(base, 'second');
  r.git('worktree', 'add', '-q', '-b', 'second', second);
  return { main: r.dir, second };
}
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function code(dir, id, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git(dir, 'add', '--', ...Object.keys(files));
  git(dir, 'commit', '-q', '-m', `build(${id}): code`);
  return { sha: git(dir, 'rev-parse', 'HEAD'), kind: 'build' };
}
/** The audit as the skill does it: the debt by hand, ppc finish, one commit for the records. */
function close(dir, id, commits) {
  const debt = nextDebtId(dir, loadProject(dir), 'backend');
  appendFileSync(join(dir, DEBT), `  - id: ${debt}\n    component: backend\n    title: Something ${id} left for later\n    description: A shortcut this slice took, to be paid later.\n    kind: design\n    origin: { type: slice, ref: ${id} }\n    created: 2026-10-24\n    proposed_by: ai\n    cost_of_delay: { level: low, rationale: Nothing depends on it yet. }\n    trigger: When the next slice touches it.\n    status: proposed\n`);
  finish(dir, id, { commits, tests_added: 1, decisions: [], debt_created: [debt], deviations: [] });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', `chore(${id}): close slice`);
  return debt;
}

test('two light slices that both propose debt: the main branch comes in before the second audit, and they join with no conflict and 0 errors', (t) => {
  const { main, second } = sideBySide(t);
  start(main, 'SL-001');
  start(second, 'SL-002');
  const one = [code(main, 'SL-001', { 'backend/src/a.ts': 'a\n', 'tests/a.test.ts': 'a\n' })];
  const two = [code(second, 'SL-002', { 'backend/src/b.ts': 'b\n', 'tests/b.test.ts': 'b\n' })];
  assert.equal(close(main, 'SL-001', one), 'DEBT-BE-002');

  assert.notEqual(git(second, 'status', '--porcelain'), '', 'the start of SL-002 waits uncommitted, as always');
  git(second, 'merge', '--autostash', '--no-edit', 'main');
  assert.match(git(second, 'status', '--porcelain'), /SL-002/, 'and is still there after the merge');
  // the test the two broke together is repaired inside SL-002, where its audit lists it
  two.push(code(second, 'SL-002', { 'tests/a.test.ts': 'a, with b\n' }));
  assert.equal(close(second, 'SL-002', two), 'DEBT-BE-003');

  git(main, 'merge', '-q', '--no-ff', 'second', '-m', 'merge(SL-002): the second');
  assert.deepEqual(loadProject(main).debt[0].data.entries.map((e) => e.id).filter((id) => /BE-00[23]/.test(id)).sort(), ['DEBT-BE-002', 'DEBT-BE-003']);
  assert.deepEqual(errors(main), []);
});

test('the very first slices of a project, side by side: git refuses before it merges, nothing is lost, and it works after the close', (t) => {
  const { main, second } = sideBySide(t, { closedBefore: false });
  start(main, 'SL-001');
  start(second, 'SL-002');
  const one = [code(main, 'SL-001', { 'backend/src/a.ts': 'a\n', 'tests/a.test.ts': 'a\n' })];
  const two = [code(second, 'SL-002', { 'backend/src/b.ts': 'b\n', 'tests/b.test.ts': 'b\n' })];
  finish(main, 'SL-001', { commits: one, tests_added: 1, decisions: [], debt_created: [], deviations: [] });
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'chore(SL-001): close slice');
  const before = git(second, 'status', '--porcelain');
  assert.throws(() => git(second, 'merge', '--autostash', '--no-edit', 'main'), /active\.json/);
  assert.equal(git(second, 'status', '--porcelain'), before);
  close(second, 'SL-002', two);
  git(second, 'merge', '--autostash', '--no-edit', 'main');
  git(main, 'merge', '-q', '--no-ff', 'second', '-m', 'merge(SL-002): the second');
  assert.deepEqual(errors(main), []);
});

test('the audit brings the main branch in before anything else, in both cycles and whatever the git standard', () => {
  const text = readFileSync(fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-cycle/commands/audit.md', import.meta.url)), 'utf8');
  const steps = text.slice(text.indexOf('\n## Steps'));
  const step = (n) => steps.slice(steps.indexOf(`\n${n}. `), steps.indexOf(`\n${n + 1}. `) < 0 ? undefined : steps.indexOf(`\n${n + 1}. `)).replace(/\s+/g, ' ');
  assert.match(step(1), /git merge --autostash --no-edit <main branch>/);
  assert.match(step(1), /whole test suite/);
  assert.match(step(1), /build\(<id>\)/);
  assert.match(step(1), /strict cycle the tests stay locked/);
  assert.match(step(1), /squashes its branches/);
  assert.match(step(1), /step 11 when git refuses.*active\.json/);
  assert.doesNotMatch(step(1), /printed `merge`/, 'trunk prints none');
  const last = step(11);
  assert.ok(last.search(/merge it into this branch/) < last.search(/`ppc finish` printed `merge`/), 'bringing it in does not wait for a branch standard');
});
