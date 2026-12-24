import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { RULES } from '../src/validate.mjs';
import { lines, repo } from './helpers.mjs';

// docs/enforcement.md, R7: a fix slice starts from a test that reproduces the bug, before any production code (/pp-build). That was only
// text. In the light cycle, where no red phase orders it, check-git now reads the order of the slice's commits: a commit with the test
// and no production code comes before the first commit that changes production code. That the test failed is still not something git shows.

const c13 = (found) => found.filter((f) => f.rule === 'C13');
const REPRO = '\n## Reproduction\n\nSeverity: high\nSeen by: the owner\nHow to reproduce: add a task with an empty title; it is saved\n';

/** SL-004 as a closed light fix, with the listed commits made in order: each is [subject, files]. */
function fix(t, commits, { reproduction = REPRO, started = true } = {}) {
  const r = repo(t);
  const start = r.git('rev-parse', 'HEAD');
  const listed = commits.map(([subject, files]) => ({ sha: r.commit(subject, files), kind: subject.slice(0, subject.indexOf('(')) }));
  const model = loadProject(r.dir);
  const entry = model.slices.find((x) => x.data.id === 'SL-004');
  entry.body = `${entry.body ?? ''}${reproduction}`;
  Object.assign(entry.data, { type: 'fix', status: 'done', mode: 'light', approved_by: 'reviewer', ...(started ? { started_at: start } : {}),
    audit: { commits: listed, production_lines: 0, test_lines: 0, tests_added: 1, mutation_score: null, decisions: [], debt_created: [], deviations: [] } });
  return checkGit(model, r.dir);
}
const TEST = { 'tests/tasks.test.ts': lines(3) };
const CODE = { 'src/tasks.ts': lines(2) };

test('C13 is part of the published catalog', () => {
  assert.ok('C13' in RULES);
});

test('C13: the reproducing test committed on its own, then the fix, is the order a fix takes', (t) => {
  assert.deepEqual(c13(fix(t, [['build(SL-004): reproduce the empty title', TEST], ['build(SL-004): refuse an empty title', CODE]])), []);
});

test('C13: a fix whose first code change comes with or before its test is reported', (t) => {
  for (const commits of [
    [['build(SL-004): fix and test together', { ...TEST, ...CODE }]],
    [['build(SL-004): the fix', CODE], ['build(SL-004): its test', TEST]],
  ]) {
    const found = c13(fix(t, commits));
    assert.equal(found.length, 1, JSON.stringify(commits));
    assert.match(found[0].message, /reproduces the bug/);
  }
});

test('C13: a bug not reproduced yet, a slice started before the rule, and a feature are not read', (t) => {
  const together = [['build(SL-004): fix and test together', { ...TEST, ...CODE }]];
  assert.deepEqual(c13(fix(t, together, { reproduction: '\n## Reproduction\n\nnot reproduced yet\n' })), []);
  assert.deepEqual(c13(fix(t, together, { started: false })), []);
});
