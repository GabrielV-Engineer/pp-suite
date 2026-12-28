import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { RULES } from '../src/validate.mjs';
import { lines, repo } from './helpers.mjs';

// docs/enforcement.md, R6: the kind of an audited commit was copied from the audit. Listed as `red`, a commit that weakens a test after
// the approved red one moved the baseline C06 compares against. The kind now has to be the one the commit's subject names.

const c12 = (found) => found.filter((f) => f.rule === 'C12');

/** SL-004 with one listed commit, `subject`, listed as `kind`. */
function listed(t, subject, kind, { started = true } = {}) {
  const r = repo(t);
  const base = r.git('rev-parse', 'HEAD');
  const sha = r.commit(subject, { 'src/tasks.ts': lines(3) });
  const model = loadProject(r.dir);
  Object.assign(model.slices.find((x) => x.data.id === 'SL-004').data, { status: 'done', mode: 'light', approved_by: 'reviewer', ...(started ? { started_at: base } : {}), audit: { commits: [{ sha, kind }], production_lines: 3, test_lines: 0, tests_added: 0, mutation_score: null, decisions: [], debt_created: [], deviations: [] } });
  return checkGit(model, r.dir);
}

test('C12 is part of the published catalog', () => {
  assert.ok('C12' in RULES);
});

test('C12: a kind the subject names is fine', (t) => {
  for (const [subject, kind] of [['build(SL-004): the work', 'build'], ['red(SL-004): the tests', 'red'], ['green(SL-004): the code', 'green'],
    ['refactor(SL-004): tidy', 'refactor'], ['structural(SL-004): move', 'structural'], ['refactor(SL-004): move', 'structural'], ['anything at all', 'docs']]) {
    assert.deepEqual(c12(listed(t, subject, kind)), [], `${subject} as ${kind}`);
  }
});

test('C12: a commit listed under another kind than its subject names is reported', (t) => {
  // the case that moved C06's baseline: a commit made after green, listed as red
  const found = c12(listed(t, 'green(SL-004): loosen the check', 'red'));
  assert.equal(found.length, 1);
  assert.match(found[0].message, /listed as red.*green\(SL-004\)/s);
});

test('C12: a commit named for another slice, or for none, is reported', (t) => {
  assert.equal(c12(listed(t, 'build(SL-005): other work', 'build')).length, 1);
  assert.equal(c12(listed(t, 'wip', 'build')).length, 1);
});

test('C12: a slice started before `started_at` existed is not read: its commits were named before the rule', (t) => {
  // the first real project closed 15 slices with `feat(ui): … (SL-074)` subjects, and `ppc finish` refuses on any check-git error
  assert.deepEqual(c12(listed(t, 'feat(ui): the work (SL-004)', 'build', { started: false })), []);
  assert.equal(c12(listed(t, 'feat(ui): the work (SL-004)', 'build')).length, 1);
});
