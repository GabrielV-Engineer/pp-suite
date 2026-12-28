import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { checkGit } from '../src/gitcheck.mjs';
import { start, LifecycleError } from '../src/lifecycle.mjs';
import { repo } from './helpers.mjs';

// docs/enforcement.md, R1: the guard closes the design while a slice is in progress, and C08 reads each slice's range. Between two
// slices nothing did, so a blueprint edited there (a higher budget, `src/**` in generated_paths, another default cycle) was the design the
// next slice was checked against. Once a slice has started, the blueprint changes only by a revision a person decided: a change request
// opened at the revision before (`ppc decide-change` wrote its decided_by), or a cut a person chose in additions.yaml.

const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const c14 = (found) => found.filter((f) => f.rule === 'C14');
const BP = '.architect/blueprint.yaml';
const raise = (text) => text.replace(/^revision: (\d+)/m, (_, n) => `revision: ${Number(n) + 1}`);
const budget = (text) => text.replace(/max_slice_production_lines: \d+/, 'max_slice_production_lines: 1500');
const request = (status, decided = true) =>
  `---\nid: CR-0002\ntitle: Raise the budget for the import\nstatus: ${status}\nraised_by: SL-001\nblueprint_revision: 1\n${decided ? 'decided_by: reviewer\n' : ''}affects:\n  constraints: [CON-001]\n---\n\n## Problem\n\nThe import needs more room.\n`;

/** A project whose SL-001 started at the base commit and then closed; `after` is committed after it. */
function afterASlice(t, after = {}) {
  const r = repo(t);
  const started = r.git('rev-parse', 'HEAD');
  const file = '.sddpp/slices/SL-001-deployable-skeleton.md';
  r.commit('chore(SL-001): close', { [file]: read(r.dir, file).replace(/^status: .*$/m, `status: done\nstarted_at: ${started}`) });
  for (const [message, files] of Object.entries(after)) r.commit(message, files);
  return r;
}

test('C14: after a slice has started, a blueprint edit that does not raise the revision is reported', (t) => {
  const r0 = repo(t);
  const r = afterASlice(t, { 'chore: room to grow': { [BP]: budget(read(r0.dir, BP)) } });
  const found = c14(checkGit(loadProject(r.dir), r.dir));
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.equal(found[0].severity, 'error');
  assert.equal(found[0].file, BP);
  assert.match(found[0].message, /revision/);
  assert.match(found[0].message, /change request/);
});

test('C14: raising the revision is not enough: a person decided the change', (t) => {
  const r0 = repo(t);
  const raised = raise(budget(read(r0.dir, BP)));
  const alone = afterASlice(t, { 'docs(design): more room': { [BP]: raised } });
  assert.equal(c14(checkGit(loadProject(alone.dir), alone.dir)).length, 1, 'a revision the agent raised on its own');
  const undecided = afterASlice(t, { 'docs(design): more room': { [BP]: raised, '.sddpp/change-requests/CR-0002-room.md': request('open', false) } });
  assert.equal(c14(checkGit(loadProject(undecided.dir), undecided.dir)).length, 1, 'a request still open is not a decision');
  const applied = afterASlice(t, { 'docs(design): apply CR-0002': { [BP]: raised, '.sddpp/change-requests/CR-0002-room.md': request('applied') } });
  assert.deepEqual(c14(checkGit(loadProject(applied.dir), applied.dir)), []);
});

test('C14: a cut a person chose in additions.yaml raises the revision too', (t) => {
  const r0 = repo(t);
  const addition = (applied) =>
    `additions:\n  - id: ADD-001\n    what: A dark appearance for the list\n    origin: not_requested\n    cost: one theme to keep\n    if_cut: no dark mode\n    later: { effort: easy, revisit_when: someone asks }\n    recommendation: cut\n    decision: cut\n    decided_by: reviewer\n    applied: ${applied}\n`;
  const r = afterASlice(t, { 'docs(design): the additions': { '.architect/additions.yaml': addition(false) } });
  r.commit('docs(design): apply the cuts', { [BP]: raise(read(r.dir, BP)), '.architect/additions.yaml': addition(true) });
  assert.deepEqual(c14(checkGit(loadProject(r.dir), r.dir)), []);
});

test('C14: before any slice has started the design phases write the blueprint freely, and other design files are not read', (t) => {
  const r = repo(t);
  r.commit('docs(design): tune the budget', { [BP]: budget(read(r.dir, BP)) });
  assert.deepEqual(c14(checkGit(loadProject(r.dir), r.dir)), []);
  const later = afterASlice(t, { 'docs(design): a new screen': { '.architect/architecture.md': 'more\n' } });
  assert.deepEqual(c14(checkGit(loadProject(later.dir), later.dir)), []);
});

test('ppc start refuses a slice while the blueprint holds a change no person decided', (t) => {
  // A slice that began at the base commit (it was stopped and is ready again, or a fixture): the blueprint edited after it is undecided.
  const r = repo(t);
  const file = '.sddpp/slices/SL-001-deployable-skeleton.md';
  r.commit('chore: SL-001 began here', { [file]: read(r.dir, file).replace(/^status: .*$/m, `status: ready\nstarted_at: ${r.git('rev-parse', 'HEAD')}`) });
  r.commit('chore: room to grow', { [BP]: budget(read(r.dir, BP)) });
  assert.throws(() => start(r.dir, 'SL-001'), (e) => e instanceof LifecycleError && /C14/.test(e.message) && /blueprint/.test(e.message));
  assert.match(read(r.dir, file), /^status: ready$/m, 'nothing was done');
});
