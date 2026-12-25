import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { approveRed, start } from '../src/lifecycle.mjs';
import { lines, repo } from './helpers.mjs';

// docs/enforcement.md, R6 and R9: C06 compared the tests at the end of the slice with the last commit the audit lists as red, and C12 reads
// that kind from the commit's subject, which the agent writes. A commit that weakens a test after green, made as `red(SL-001): …`, moved the
// baseline past itself. `ppc approve-red` now records the commit the person approved (`red_approved_at`), and C06 starts there.

const SLICE = '.sddpp/slices/SL-001-deployable-skeleton.md';
const slice = (dir) => loadProject(dir).slices.find((s) => s.data.id === 'SL-001');
const c06 = (found) => found.filter((f) => f.rule === 'C06');

function approved(t) {
  const r = repo(t);
  start(r.dir, 'SL-001');
  const red = r.commit('red(SL-001): the tests', { 'tests/health.test.js': lines(3) });
  approveRed(r.dir, 'reviewer');
  return { ...r, red };
}

test('approve-red records the commit the person approved', (t) => {
  const r = approved(t);
  assert.equal(slice(r.dir).data.red_approved_at, r.red);
  assert.match(readFileSync(join(r.dir, SLICE), 'utf8'), new RegExp(`^red_approved_at: ${r.red}$`, 'm'));
});

test('C06: a commit made as red after the approval does not move the baseline', (t) => {
  const r = approved(t);
  const green = r.commit('green(SL-001): the code', { 'src/health.js': lines(5) });
  const weakened = r.commit('red(SL-001): one more test', { 'tests/health.test.js': 'test("nothing", () => {});\n' });
  const model = loadProject(r.dir);
  const s = model.slices.find((x) => x.data.id === 'SL-001').data;
  s.audit = { commits: [{ sha: r.red, kind: 'red' }, { sha: green, kind: 'green' }, { sha: weakened, kind: 'red' }], production_lines: 5, test_lines: 3, tests_added: 1, mutation_score: null, decisions: [], debt_created: [], deviations: [] };
  const found = c06(checkGit(model, r.dir, { tips: new Map([['SL-001', 'HEAD']]) }));
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0].message, /tests\/health\.test\.js/);
  assert.match(found[0].message, new RegExp(r.red.slice(0, 7)));
});
