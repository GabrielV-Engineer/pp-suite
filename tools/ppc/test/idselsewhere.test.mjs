import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openChange } from '../src/changes.mjs';
import { nextDebtId } from '../src/debtfile.mjs';
import { loadProject } from '../src/load.mjs';
import { status } from '../src/lifecycle.mjs';
import { validateModel } from '../src/validate.mjs';
import { repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-05: two worktrees made the same CR- or DEBT- id, and the merge stopped everything until someone renumbered.

const DEBT = '.sddpp/debt.yaml';
const open = (dir, title) => openChange(dir, { design: true, title, problem: 'The design does not say enough.', proposal: 'Say it in the quality attribute.', qas: ['QA-004'] }).change;
const nextDebt = (dir, component = 'backend') => nextDebtId(dir, loadProject(dir), component);
/** What an agent does in /pp-audit: it writes the entry by hand, in the style of the register. */
const addDebt = (dir, id, component = 'backend') => appendFileSync(join(dir, DEBT), `  - id: ${id}\n    component: ${component}\n    title: Something left for later\n    description: A shortcut this slice took, to be paid later.\n    kind: design\n    origin: { type: slice, ref: SL-001 }\n    created: 2026-10-24\n    proposed_by: ai\n    cost_of_delay: { level: low, rationale: Nothing depends on it yet. }\n    trigger: When the next slice touches it.\n    status: proposed\n`);
const errors = (dir) => validateModel(loadProject(dir)).filter((f) => f.severity === 'error');

function trees(t, ...names) {
  const r = repo(t);
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return { r, dirs: names.map((name) => { r.git('worktree', 'add', '-q', '-b', name, join(base, name)); return join(base, name); }) };
}

test('a change request opened in each of three worktrees gets a number of its own, and they merge without T12', (t) => {
  const { r, dirs: [b, c] } = trees(t, 'second', 'third');
  assert.deepEqual([open(r.dir, 'The first change'), open(b, 'The second change'), open(c, 'The third change')], ['CR-0002', 'CR-0003', 'CR-0004']);
  assert.equal(open(r.dir, 'One more from the first'), 'CR-0005');
  assert.equal(open(r.dir, 'And another, after its own'), 'CR-0006');
  for (const dir of [r.dir, b, c]) {
    r.git('-C', dir, 'add', '-A');
    r.git('-C', dir, 'commit', '-qm', 'chore: a request');
  }
  r.git('merge', '-q', 'second', '-m', 'merge second');
  r.git('merge', '-q', 'third', '-m', 'merge third');
  assert.deepEqual(errors(r.dir), []);
});

test('the next debt id of a component counts what other worktrees wrote, committed or not', (t) => {
  const { r, dirs: [tree] } = trees(t, 'second');
  assert.equal(nextDebt(tree), 'DEBT-BE-002');
  addDebt(r.dir, 'DEBT-BE-002');
  assert.equal(nextDebt(tree), 'DEBT-BE-003');
  assert.equal(nextDebt(tree, 'database'), 'DEBT-DB-002', 'another component keeps its own count');
  // quotes, the id after another key, and conflict marks a merge left do not hide an id
  writeFileSync(join(r.dir, DEBT), `<<<<<<< HEAD\n${readFileSync(join(r.dir, DEBT), 'utf8').replace('- id: DEBT-BE-002\n    component: backend', '- component: backend\n    id: "DEBT-BE-011"')}`);
  assert.equal(nextDebt(tree), 'DEBT-BE-012');
});

test('ppc status names the next debt id when another worktree took the one this folder would use, with a slice open or not', (t) => {
  const { r, dirs: [tree] } = trees(t, 'second');
  const alone = status(tree).text;
  assert.doesNotMatch(alone, /DEBT/);
  addDebt(r.dir, 'DEBT-BE-002');
  assert.ok(status(tree).text.startsWith(`${alone}\n`));
  assert.match(status(tree).text, /DEBT-BE-003 \(backend\)/);
  assert.doesNotMatch(status(tree).text, /DEBT-(DB|FE)/, 'only what changed');
  assert.doesNotMatch(status(r.dir).text, /DEBT/, 'the folder that has it needs no notice');
  const slice = join(tree, loadProject(tree).slices.find((s) => s.data.id === 'SL-001').file);
  writeFileSync(slice, readFileSync(slice, 'utf8').replace(/^status: .*$/m, 'status: in_progress\nphase: green'));
  assert.match(status(tree).text, /^SL-001 .* phase green\n.*DEBT-BE-003 \(backend\)/);
});

test('ppc status still answers when this folder has a register nobody can read, or entries without an id', (t) => {
  const { r, dirs: [tree] } = trees(t, 'second');
  addDebt(r.dir, 'DEBT-BE-002');
  for (const text of ['entries:\n', '', 'entries: [}\n', 'entries:\n  - component: backend\n  - text\n  -\n']) {
    writeFileSync(join(tree, DEBT), text);
    assert.match(status(tree).text, /^no slice is in progress/, JSON.stringify(text));
  }
});
