import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { RULES } from '../src/validate.mjs';
import { repo } from './helpers.mjs';

// Found in the operations pilot (docs/operations.md): ppc finish refused an audit, the script that called it went on, and a commit named
// "close slice" was pushed with the slice still in progress. Neither validate nor check-git said so, and CI was green.

const c16 = (r, status) => {
  const model = loadProject(r.dir);
  if (status) model.slices.find((x) => x.data.id === 'SL-001').data.status = status;
  return checkGit(model, r.dir).filter((f) => f.rule === 'C16');
};

test('C16: a commit says the slice is closed and its record says it is not', (t) => {
  const r = repo(t);
  const sha = r.commit('chore(SL-001): close slice', { '.sddpp/note.md': 'x\n' });
  const found = c16(r, 'in_progress');
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, 'error');
  assert.match(found[0].file, /SL-001/);
  assert.ok(found[0].message.includes(sha.slice(0, 7)) && /ppc finish/.test(found[0].message), found[0].message);
  assert.ok('C16' in RULES);
});

test('C16: closing it for real settles it, however many commits say so', (t) => {
  const r = repo(t);
  r.commit('chore(SL-001): close slice', { '.sddpp/note.md': 'x\n' });
  r.commit('chore(SL-001): close slice', { '.sddpp/note.md': 'y\n' });
  assert.deepEqual(c16(r, 'done'), []);
  assert.equal(c16(r, 'in_progress').length, 1, 'one finding for the slice, not one per commit');
});

test('C16: a slice nobody said was closed, or dropped after it, is not reported', (t) => {
  const r = repo(t);
  r.commit('chore(SL-001): start', { '.sddpp/note.md': 'x\n' });
  r.commit('docs: how to close slice SL-001', { '.sddpp/note.md': 'y\n' });
  assert.deepEqual(c16(r, 'in_progress'), []);
  r.commit('chore(SL-001): close slice', { '.sddpp/note.md': 'z\n' });
  assert.deepEqual(c16(r, 'dropped'), []);
});
