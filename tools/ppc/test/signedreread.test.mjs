import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { reread } from '../src/lifecycle.mjs';
import { repo } from './helpers.mjs';

// docs/enforcement.md, R23: `blueprint_revision` says which design a slice was planned against. Raising it says a person read what changed, so
// `ppc reread` signs it. In the first real project 19 slices were raised by hand inside a documentation commit (issue #5).

const BP = '.architect/blueprint.yaml';
const S2 = '.sddpp/slices/SL-002-create-and-list-tasks.md';
const S3 = '.sddpp/slices/SL-003-complete-a-task.md';
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const at = (text, n) => text.replace(/^blueprint_revision: \d+$/m, `blueprint_revision: ${n}`);
const c15 = (r) => checkGit(loadProject(r.dir), r.dir).filter((f) => f.rule === 'C15');

/** A project pinned to a version of ppc, whose design then moved to revision 2. */
function moved(t, { pinned = true } = {}) {
  const r = repo(t);
  if (pinned) r.commit('chore: pin ppc', { '.sddpp/ppc-version': `${'a'.repeat(40)}\n` });
  r.commit('docs(design): revision 2', { [BP]: read(r.dir, BP).replace(/^revision: 1$/m, 'revision: 2') });
  return r;
}

test('C15: a slice moved to a newer design by hand is an error that names the slice and the command', (t) => {
  const r = moved(t);
  r.commit('docs(log): notes', { [S2]: at(read(r.dir, S2), 2) });
  const found = c15(r);
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.equal(found[0].severity, 'error');
  assert.equal(found[0].file, S2);
  assert.match(found[0].message, /SL-002/);
  assert.match(found[0].message, /ppc reread/);
});

test('C15: ppc reread signs it, and only for the revision that was read', (t) => {
  const r = moved(t);
  reread(r.dir, { ids: ['SL-002'], by: 'reviewer' });
  r.commit('docs(slices): reread', {});
  assert.deepEqual(c15(r), []);
  r.commit('docs(design): revision 3', { [BP]: read(r.dir, BP).replace(/^revision: 2$/m, 'revision: 3') });
  r.commit('docs(log): notes', { [S2]: at(read(r.dir, S2), 3) });
  assert.equal(c15(r).length, 1, 'the signature for revision 2 does not cover revision 3');
});

test('C15: what a project did before it was pinned to a version of ppc is not read', (t) => {
  const never = moved(t, { pinned: false });
  never.commit('docs(log): notes', { [S2]: at(read(never.dir, S2), 2) });
  assert.deepEqual(c15(never), []);
  never.commit('chore: pin ppc', { '.sddpp/ppc-version': `${'a'.repeat(40)}\n` });
  assert.deepEqual(c15(never), []);
  never.commit('docs(log): more notes', { [S3]: at(read(never.dir, S3), 2) });
  assert.deepEqual(c15(never).map((f) => f.file), [S3], 'from there on it is');
});

test('C15: a new slice says the current revision, and an edit that leaves it alone is free', (t) => {
  const r = moved(t);
  const fresh = at(read(r.dir, S2), 2).replaceAll('SL-002', 'SL-090');
  r.commit('docs(slices): plan', { '.sddpp/slices/SL-090-another.md': fresh, [S3]: `${read(r.dir, S3)}\nA note.\n` });
  assert.deepEqual(c15(r), []);
});

test('C15: renaming the file, or deleting the slice and writing it again, does not make it new', (t) => {
  const r = moved(t);
  const text = read(r.dir, S2);
  r.git('rm', '-q', S2);
  r.commit('docs(slices): rename', { '.sddpp/slices/SL-002-tasks.md': at(text, 2) });
  assert.equal(c15(r).length, 1);
  const again = moved(t);
  again.git('rm', '-q', S3);
  again.commit('docs(slices): drop', {});
  again.commit('docs(slices): plan it again', { [S3]: at(text.replaceAll('SL-002', 'SL-003'), 2) });
  assert.equal(c15(again).length, 1);
});

test('C15: putting the old revision back, or signing afterwards, settles it; raising it again does not', (t) => {
  const r = moved(t);
  r.commit('docs(log): notes', { [S2]: at(read(r.dir, S2), 2) });
  r.commit('docs(slices): put it back', { [S2]: at(read(r.dir, S2), 1) });
  assert.deepEqual(c15(r), []);
  r.commit('docs(log): notes again', { [S2]: at(read(r.dir, S2), 2) });
  assert.equal(c15(r).length, 1);
  r.write({ [S2]: at(read(r.dir, S2), 1) });
  reread(r.dir, { ids: ['SL-002'], by: 'reviewer' });
  r.commit('docs(slices): reread', {});
  assert.deepEqual(c15(r), []);
});

test('C15: a merge is read too', (t) => {
  const r = moved(t);
  r.git('checkout', '-q', '-b', 'side');
  r.commit('docs(log): notes', { [S2]: at(read(r.dir, S2), 2) });
  r.git('checkout', '-q', '-');
  r.commit('chore: other', { 'notes.md': 'x\n' });
  r.git('merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  assert.equal(c15(r).length, 1);
});
