import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { FAKE } from './automatic.mjs';
import { errors, git, put } from './joinproject.mjs';
import { ONE, strict } from './strictproject.mjs';

// docs/parallel-plan.md, PAR-37: the smaller faults that a trial with real chats found, and the debt of a slice that is reopened.

test('approving the tests lets a slice go on whose last chat had ended with a question', (t) => {
  const p = strict(t, { 'SL-003': ['strict-ask', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  assert.equal(p.run().status, 'waiting');
  const f = p.folder('SL-003');
  put(f, { 'tests/SL-003.test.ts': 'by hand\n' });
  git(f, 'add', 'tests');
  git(f, 'commit', '-qm', 'red(SL-003): tests');
  assert.equal(p.run().status, 'waiting', 'the commit alone is no decision');
  p.yes('SL-003');
  assert.deepEqual(p.run().joined, ['SL-003']);
  assert.equal(p.launches('SL-003').length, 2);
});

test('a decision that was already asked is named each time the program ends', (t) => {
  const p = strict(t, { 'SL-003': ['strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  assert.equal(p.run().status, 'decide');
  const again = p.run();
  assert.equal(again.status, 'waiting');
  assert.deepEqual(again.unanswered.map((u) => [u.slice, u.id]), [['SL-003', 'SL-003']]);
  const text = spawnSync('node', [new URL('../bin/ppc.mjs', import.meta.url).pathname, 'parallel', 'run'], { cwd: p.dir, env: p.env, encoding: 'utf8' }).stdout;
  assert.match(text, /SL-003 waits for your answer[\s\S]*Read the committed tests[\s\S]*ppc ask inbox --all/);
});

test('the debt that a closed slice paid is scheduled again when it is reopened, and paid when it closes', (t) => {
  const p = strict(t, { 'SL-006': ['strict'] }, { only: ['SL-006'], settings: ONE });
  const dir = join(p.dir, '.sddpp/slices');
  const file = join(dir, readdirSync(dir).find((f) => f.startsWith('SL-006')));
  writeFileSync(file, `${readFileSync(file, 'utf8').replace(/^type: .*$/m, 'type: fix\npays: [DEBT-DB-901]')}\n## Reproduction\n\nIt answers 200.\n`);
  appendFileSync(join(p.dir, '.sddpp/debt.yaml'), '  - id: DEBT-DB-901\n    component: database\n    title: To be paid\n    description: A shortcut an earlier slice took.\n    kind: design\n    origin: { type: slice, ref: SL-002 }\n    created: 2026-10-24\n    proposed_by: ai\n    cost_of_delay: { level: low, rationale: Nothing depends on it yet. }\n    trigger: When the next slice touches it.\n    status: scheduled\n    approved_by: Owner\n    paid_by: SL-006\n');
  git(p.dir, 'commit', '-qam', 'debt');
  assert.deepEqual(errors(p.dir), []);
  p.run();
  p.yes('SL-006');
  p.run();
  p.yes('SL-006');
  spawnSync(join(FAKE, 'claude'), ['--session-id', 'x'], { cwd: p.folder('SL-006'), env: p.env });
  const debt = () => loadProject(p.folder('SL-006')).debt.flatMap((d) => d.data.entries).find((e) => e.id === 'DEBT-DB-901').status;
  assert.equal(debt(), 'paid');
  p.back('SL-006', 'one more case for the empty title');
  assert.equal(debt(), 'scheduled');
  assert.deepEqual(p.drive().joined, ['SL-006']);
  assert.equal(loadProject(p.dir).debt.flatMap((d) => d.data.entries).find((e) => e.id === 'DEBT-DB-901').status, 'paid');
  assert.deepEqual(errors(p.dir), []);
});
