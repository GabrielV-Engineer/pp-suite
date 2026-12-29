import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { applyChange, decideChange, openChange } from '../src/changes.mjs';
import { writeConstitution } from '../src/constitution.mjs';
import { reread, start } from '../src/lifecycle.mjs';
import { repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-06: two change requests opened at the same revision left a C14 in the history, and no slice could start.

const BP = '.architect/blueprint.yaml';
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const c14 = (dir) => checkGit(loadProject(dir), dir).filter((f) => f.rule === 'C14');
const open = (dir, title) => openChange(dir, { design: true, title, problem: 'The design does not say enough.', proposal: 'Say it in the quality attribute.', qas: ['QA-004'] }).change;
const accept = (dir, id) => decideChange(dir, id, { decision: 'accept', by: 'owner' });
/** Change the design (its budget, to `n`) and raise the revision, as /pp-change does. */
const revise = (dir, n) => {
  writeFileSync(join(dir, BP), read(dir, BP).replace(/max_slice_production_lines: \d+/, `max_slice_production_lines: ${n}`).replace(/^revision: (\d+)/m, (_, x) => `revision: ${Number(x) + 1}`));
  writeConstitution(dir);
};

/** SL-001 began at the base commit and is ready again, so C14 reads what follows. */
function project(t) {
  const r = repo(t);
  const file = '.sddpp/slices/SL-001-deployable-skeleton.md';
  r.commit('chore: SL-001 began here', { [file]: read(r.dir, file).replace(/^status: .*$/m, `status: ready\nstarted_at: ${r.git('rev-parse', 'HEAD')}`) });
  return r;
}

test('one folder: two requests opened at the same revision are applied one after the other, and a slice starts', (t) => {
  const r = project(t);
  const ids = [open(r.dir, 'The first change'), open(r.dir, 'The second change')];
  for (const [i, id] of ids.entries()) {
    accept(r.dir, id);
    revise(r.dir, 210 + i);
    applyChange(r.dir, id);
    r.commit(`docs(design): ${id}`, {});
  }
  assert.deepEqual(c14(r.dir), []);
  reread(r.dir, { all: true, by: 'owner' });
  assert.equal(start(r.dir, 'SL-001').slice, 'SL-001');
});

test('both accepted first, in either order, and the request marked applied in a commit after the design', (t) => {
  for (const order of [[0, 1], [1, 0]]) {
    const r = project(t);
    const ids = [open(r.dir, 'The first change'), open(r.dir, 'The second change')];
    ids.forEach((id) => accept(r.dir, id));
    r.commit('chore: decided', {});
    for (const i of order) {
      revise(r.dir, 210 + i);
      r.commit(`docs(design): ${ids[i]}`, {});
      applyChange(r.dir, ids[i]);
      r.commit('chore: applied', {});
    }
    assert.deepEqual(c14(r.dir), [], String(order));
  }
});

test('one accepted request covers one raise: the next is reported, whether the request was marked applied or not', (t) => {
  for (const mark of [true, false]) {
    const r = project(t);
    const id = open(r.dir, 'The only change');
    accept(r.dir, id);
    revise(r.dir, 210);
    if (mark) applyChange(r.dir, id);
    r.commit(`docs(design): ${id}`, {});
    assert.deepEqual(c14(r.dir), []);
    revise(r.dir, 900);
    const sha = r.commit('docs(design): more room', {});
    const found = c14(r.dir);
    assert.equal(found.length, 1, `marked: ${mark}`);
    assert.ok(found[0].message.includes(sha.slice(0, 7)));
  }
});

test('two requests carried out in one raise do not leave one over for the next', (t) => {
  const r = project(t);
  const ids = [open(r.dir, 'The first change'), open(r.dir, 'The second change')];
  ids.forEach((id) => accept(r.dir, id));
  revise(r.dir, 210);
  ids.forEach((id) => applyChange(r.dir, id));
  r.commit('docs(design): both', {});
  assert.deepEqual(c14(r.dir), []);
  revise(r.dir, 900);
  r.commit('docs(design): more room', {});
  assert.equal(c14(r.dir).length, 1);
});

test('a request applied before the first slice, or still open, covers nothing', (t) => {
  const r = repo(t);
  const old = open(r.dir, 'Before any slice');
  accept(r.dir, old);
  revise(r.dir, 210);
  applyChange(r.dir, old);
  const base = r.commit('docs(design): before', {});
  const file = '.sddpp/slices/SL-001-deployable-skeleton.md';
  r.commit('chore: SL-001 began here', { [file]: read(r.dir, file).replace(/^status: .*$/m, `status: ready\nstarted_at: ${base}`) });
  open(r.dir, 'Nobody decided it');
  revise(r.dir, 900);
  r.commit('docs(design): more room', {});
  assert.equal(c14(r.dir).length, 1);
});

function second(t, r) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, 'second');
  r.git('worktree', 'add', '-q', '-b', 'second', dir);
  return { dir, git: (...a) => r.git('-C', dir, ...a) };
}

test('two worktrees do not both take the same revision: the second is told where the first is, and goes on once it is brought in', (t) => {
  const r = project(t);
  const ids = [open(r.dir, 'The first change'), open(r.dir, 'The second change')];
  ids.forEach((id) => accept(r.dir, id));
  r.commit('chore: decided', {});
  const w = second(t, r);
  revise(w.dir, 210);
  applyChange(w.dir, ids[0]);
  w.git('add', '-A');
  w.git('commit', '-qm', `docs(design): ${ids[0]}`);

  revise(r.dir, 220);
  assert.throws(() => applyChange(r.dir, ids[1]), (e) => e.message.includes('revision 2') && e.message.includes(w.dir) && /raise it to 3/.test(e.message));
  assert.equal(loadProject(r.dir).changeRequests.find((c) => c.data.id === ids[1]).data.status, 'accepted', 'nothing was done');

  r.git('checkout', '-q', '--', '.');
  r.git('merge', '-q', '--no-ff', 'second', '-m', 'merge second');
  revise(r.dir, 220);
  applyChange(r.dir, ids[1]);
  r.commit(`docs(design): ${ids[1]}`, {});
  assert.deepEqual(c14(r.dir), []);
});

test('two designs raised at once and not committed: the first to apply its request goes on, and the other is stopped', (t) => {
  const r = project(t);
  const ids = [open(r.dir, 'The first change'), open(r.dir, 'The second change')];
  ids.forEach((id) => accept(r.dir, id));
  r.commit('chore: decided', {});
  const w = second(t, r);
  revise(w.dir, 210);
  revise(r.dir, 220);
  assert.equal(applyChange(r.dir, ids[1]).status, 'applied');
  assert.throws(() => applyChange(w.dir, ids[0]), (e) => e.message.includes(r.dir));
});

test('a worktree that already has this very design does not hold a request back', (t) => {
  const r = project(t);
  const ids = [open(r.dir, 'The first change'), open(r.dir, 'The second change')];
  ids.forEach((id) => accept(r.dir, id));
  revise(r.dir, 210);
  applyChange(r.dir, ids[0]);
  r.commit('docs(design): both, one marked', {});
  second(t, r);
  assert.equal(applyChange(r.dir, ids[1]).status, 'applied');
});
