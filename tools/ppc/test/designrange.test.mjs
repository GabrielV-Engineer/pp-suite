import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { finish, start, stop, LifecycleError } from '../src/lifecycle.mjs';
import { lines, repo } from './helpers.mjs';

// docs/enforcement.md, R1: C08 used to read only the commits an audit lists, so a design change in a commit the audit left out went
// unseen, and `ppc finish` closed a slice over uncommitted changes to the design. `ppc start` now records where the slice began, and the
// design may differ at its end only through a change request that raised the blueprint's revision.

const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const c08 = (found) => found.filter((f) => f.rule === 'C08');
const fails = (fn, pattern) => assert.throws(fn, (e) => e instanceof LifecycleError && pattern.test(e.message));

/** SL-004 with an audit of one listed build commit, made after `before` (the commits in between are not listed). */
function slice(t, before = {}, { screens = false } = {}) {
  const r = repo(t, { screens });
  const started = r.git('rev-parse', 'HEAD');
  for (const [message, files] of Object.entries(before)) r.commit(message, files);
  const sha = r.commit('build(SL-004): the work', { 'src/tasks.ts': lines(3) });
  const model = loadProject(r.dir);
  const s = model.slices.find((x) => x.data.id === 'SL-004').data;
  Object.assign(s, { status: 'done', mode: 'light', approved_by: 'reviewer', started_at: started, audit: { commits: [{ sha, kind: 'build' }], production_lines: 3, test_lines: 0, tests_added: 0, mutation_score: null, decisions: [], debt_created: [], deviations: [] } });
  return { ...r, model, s };
}

test('start records the commit the slice began at, and stop forgets it', (t) => {
  const r = repo(t);
  const head = r.git('rev-parse', 'HEAD');
  start(r.dir, 'SL-001');
  assert.equal(loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').data.started_at, head);
  stop(r.dir, 'SL-001');
  assert.equal(loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').data.started_at, undefined);
});

test('C08: a design change in a commit the audit does not list is reported', (t) => {
  const b = slice(t, { 'docs: tidy the architecture': { '.architect/architecture.md': 'rewritten\n' } });
  const found = c08(checkGit(b.model, b.dir));
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0].message, /while the slice was in progress.*\.architect\/architecture\.md/s);
  assert.match(found[0].message, /change request/);
});

test('C08: raising the budget in the blueprint during the slice is a design change too', (t) => {
  const bp = (dir) => read(dir, '.architect/blueprint.yaml');
  const r0 = repo(t);
  const raised = bp(r0.dir).replace(/max_slice_production_lines: \d+/, 'max_slice_production_lines: 5000');
  const b = slice(t, { 'chore: room to grow': { '.architect/blueprint.yaml': raised } });
  assert.equal(c08(checkGit(b.model, b.dir)).length, 1);
});

test('C08: a change request applied during the slice (the revision rose) is the way the design changes', (t) => {
  const r0 = repo(t);
  const revised = read(r0.dir, '.architect/blueprint.yaml').replace(/^revision: (\d+)/m, (_, n) => `revision: ${Number(n) + 1}`);
  const b = slice(t, { 'docs(design): apply CR-0002': { '.architect/blueprint.yaml': revised, '.architect/architecture.md': 'revised\n' } });
  assert.deepEqual(c08(checkGit(b.model, b.dir)), []);
});

test('C08: naming the command that opens the real app is not a design change', (t) => {
  const r0 = repo(t, { screens: true });
  const ui = read(r0.dir, '.architect/ui.md').replace('check: npm run ui-check', 'check: node scripts/screens.mjs');
  const b = slice(t, { 'docs(design): app.check': { '.architect/ui.md': ui } }, { screens: true });
  assert.deepEqual(c08(checkGit(b.model, b.dir)), []);
});

test('C08: a redraw that was due when the slice began may change the interface, and nothing else', (t) => {
  const r0 = repo(t, { screens: true });
  const due = read(r0.dir, '.architect/ui.md').replace('    name: Tasks\n', '    name: Tasks\n    redraw_before: the filter is not drawn yet\n');
  const redrawn = due.replace('    redraw_before: the filter is not drawn yet\n', '');
  const build = (t2, extra) => {
    const r = repo(t2, { screens: true });
    r.commit('docs(design): CR-0002 asks for a redraw', { '.architect/ui.md': due });
    const started = r.git('rev-parse', 'HEAD');
    r.commit('docs(design): redraw SCR-01', { '.architect/ui.md': redrawn, '.architect/ui/mockups/SCR-01.html': '<html>new</html>\n', ...extra });
    const sha = r.commit('build(SL-004): the work', { 'src/tasks.ts': lines(3) });
    const model = loadProject(r.dir);
    Object.assign(model.slices.find((x) => x.data.id === 'SL-004').data, { status: 'done', mode: 'light', approved_by: 'reviewer', started_at: started, audit: { commits: [{ sha, kind: 'build' }], production_lines: 3, test_lines: 0, tests_added: 0, mutation_score: null, decisions: [], debt_created: [], deviations: [] } });
    return checkGit(model, r.dir);
  };
  assert.deepEqual(c08(build(t, {})), []);
  assert.equal(c08(build(t, { '.architect/architecture.md': 'also this\n' })).length, 1);
});

test('C08: a slice closed before started_at existed is read as before', (t) => {
  const b = slice(t, { 'docs: tidy the architecture': { '.architect/architecture.md': 'rewritten\n' } });
  delete b.s.started_at;
  assert.deepEqual(c08(checkGit(b.model, b.dir)), []);
});

test('finish refuses a slice while the design has uncommitted changes', (t) => {
  const r = repo(t);
  r.write({ '.architect/blueprint.yaml': read(r.dir, '.architect/blueprint.yaml').replace('budgets:', 'default_mode: light\nbudgets:') });
  r.git('commit', '-q', '-am', 'light');
  start(r.dir, 'SL-001');
  const sha = r.commit('build(SL-001): the skeleton', { 'src/app.ts': lines(3), 'tests/app.test.ts': lines(2) });
  r.write({ '.architect/architecture.md': 'an edit nobody committed\n' });
  fails(() => finish(r.dir, 'SL-001', { commits: [{ sha, kind: 'build' }], tests_added: 1 }), /\.architect\/architecture\.md/);
  assert.equal(loadProject(r.dir).slices.find((s) => s.data.id === 'SL-001').data.status, 'in_progress');
});
