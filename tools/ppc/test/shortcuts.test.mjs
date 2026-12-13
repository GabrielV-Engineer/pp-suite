import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { repo, CLI } from './helpers.mjs';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { parseShortcut, shortcutsOf, proposeShortcutDebt } from '../src/shortcuts.mjs';

// A `shortcut: <the limit>, <when to upgrade>` comment marks a simplification left on purpose (the convention Ponytail uses). The ones a
// slice added are offered as proposed debt at its close, so a deferral does not quietly become permanent (docs/tools.md).

test('parseShortcut: the comment marker in any common syntax, the limit and the upgrade split at the first comma', () => {
  const cases = [
    ['  const c = new Map(); // shortcut: in-memory cache, move to Redis past one instance', { ceiling: 'in-memory cache', upgrade: 'move to Redis past one instance' }],
    ['rows = scan(t)  # shortcut: linear scan, index it past 10k rows', { ceiling: 'linear scan', upgrade: 'index it past 10k rows' }],
    ['-- shortcut: no index, add one when the table passes 1M rows', { ceiling: 'no index', upgrade: 'add one when the table passes 1M rows' }],
    ['/* shortcut: polling every 5 s, switch to events */', { ceiling: 'polling every 5 s', upgrade: 'switch to events' }],
    ['<!-- shortcut: a static list, load it from the API -->', { ceiling: 'a static list', upgrade: 'load it from the API' }],
    ['; ponytail: hardcoded port, read it from config', { ceiling: 'hardcoded port', upgrade: 'read it from config' }],
    ['// shortcut: no retry', { ceiling: 'no retry', upgrade: null }],
    ['#shortcut: one tenant only, split by tenant id when a second signs up', { ceiling: 'one tenant only', upgrade: 'split by tenant id when a second signs up' }],
  ];
  for (const [line, want] of cases) assert.deepEqual(parseShortcut(line), want, line);
  for (const line of ['const shortcut = 1;', 'press the shortcut: Ctrl+S', '// keyboard shortcut: Ctrl+S saves', '// shortcut:', 'shortcut: plain text, not a comment'])
    assert.equal(parseShortcut(line), null, line);
});

/** SL-001 left one shortcut; SL-002 adds three, and removes one it had added. */
function project(t) {
  const r = repo(t);
  r.commit('feat(SL-001): the skeleton', { 'src/server.ts': 'export const start = () => 1; // shortcut: one process, cluster it past 100 rps\n' });
  r.commit('feat(SL-002): create a task', {
    'src/cache.ts': 'export const cache = new Map();\n// shortcut: in-memory cache, move to Redis past one instance\n',
    'src/tasks.py': 'def find(rows, id):\n    return [r for r in rows if r.id == id]  # shortcut: linear scan, index it past 10k rows\n',
    'src/tmp.ts': '// shortcut: a stub, replace it\n',
  });
  r.commit('feat(SL-002): list the tasks', {
    'src/server.ts': 'export const start = () => 1; // shortcut: one process, cluster it past 100 rps\nexport const stop = () => 0;\n',
    'migrations/002.sql': 'create table t (id int);\n-- shortcut: no index\n',
    'src/tmp.ts': 'export const real = 1;\n',
  });
  r.commit('docs: unrelated', { 'notes.md': '// shortcut: not a slice commit, ignored\n' });
  return r;
}

test('shortcutsOf: only what the slice\'s commits added and is still there, with its line now and its components', (t) => {
  const r = project(t);
  const found = shortcutsOf(r.dir, loadProject(r.dir), 'SL-002');
  assert.deepEqual(found.map((s) => [s.file, s.line, s.ceiling, s.upgrade, s.components]), [
    ['migrations/002.sql', 2, 'no index', null, ['database']],
    ['src/cache.ts', 2, 'in-memory cache', 'move to Redis past one instance', ['backend']],
    ['src/tasks.py', 2, 'linear scan', 'index it past 10k rows', ['backend']],
  ]);
  assert.deepEqual(shortcutsOf(r.dir, loadProject(r.dir), 'SL-001').map((s) => s.file), ['src/server.ts']);
  assert.deepEqual(shortcutsOf(r.dir, loadProject(r.dir), 'SL-003'), []);
});

const entries = (dir) => parse(readFileSync(join(dir, '.sddpp/debt.yaml'), 'utf8')).entries;
const mine = (dir) => entries(dir).filter((e) => e.origin.type === 'shortcut');

test('proposeShortcutDebt: one proposed entry per component, listing its shortcuts; the project stays valid; twice adds nothing', (t) => {
  const r = project(t);
  const out = proposeShortcutDebt(r.dir, 'SL-002', { today: '2026-12-13' });
  assert.equal(out.created.length, 2);
  const by = Object.fromEntries(mine(r.dir).map((e) => [e.component, e]));
  assert.deepEqual(Object.keys(by).sort(), ['backend', 'database']);
  assert.equal(by.backend.kind, 'design');
  assert.equal(by.backend.status, 'proposed');
  assert.equal(by.backend.proposed_by, 'ai');
  assert.deepEqual(by.backend.origin, { type: 'shortcut', ref: 'SL-002' });
  assert.match(by.backend.title, /2 shortcuts SL-002 left in backend/);
  assert.match(by.backend.description, /src\/cache\.ts:2 in-memory cache \(upgrade: move to Redis past one instance\)/);
  assert.match(by.database.description, /migrations\/002\.sql:2 no index \(no trigger named\)/);
  assert.equal(by.database.cost_of_delay.level, 'medium', 'a shortcut with no trigger is the one that rots');
  assert.equal(by.backend.cost_of_delay.level, 'low');
  assert.deepEqual(validateModel(loadProject(r.dir)).filter((f) => f.severity === 'error'), []);
  const again = proposeShortcutDebt(r.dir, 'SL-002', { today: '2026-12-13' });
  assert.deepEqual([again.created.length, again.kept.length], [0, 2]);
  assert.equal(mine(r.dir).length, 2);
});

test('proposeShortcutDebt --only: just the shortcuts the person picked; one it does not know is refused and nothing is written', (t) => {
  const r = project(t);
  const before = readFileSync(join(r.dir, '.sddpp/debt.yaml'), 'utf8');
  assert.throws(() => proposeShortcutDebt(r.dir, 'SL-002', { only: ['src/cache.ts:2', 'src/nope.ts:9'], today: '2026-12-13' }), /src\/nope\.ts:9 is not a shortcut SL-002 added/);
  assert.equal(readFileSync(join(r.dir, '.sddpp/debt.yaml'), 'utf8'), before);
  proposeShortcutDebt(r.dir, 'SL-002', { only: ['src/cache.ts:2'], today: '2026-12-13' });
  assert.deepEqual(mine(r.dir).map((e) => [e.component, /tasks\.py/.test(e.description)]), [['backend', false]]);
});

test('the origin of a shortcut debt is a slice that exists, and the slice\'s audit may list it as debt it created', (t) => {
  const r = project(t);
  proposeShortcutDebt(r.dir, 'SL-002', { today: '2026-12-13' });
  const model = loadProject(r.dir);
  const entry = model.debt[0].data.entries.find((e) => e.origin.type === 'shortcut');
  const slice = model.slices.find((s) => s.data.id === 'SL-002').data;
  slice.audit = { commits: [], production_lines: 1, test_lines: 1, tests_added: 1, mutation_score: null, decisions: [], debt_created: [entry.id], deviations: [] };
  assert.deepEqual(validateModel(model).filter((f) => f.rule === 'T13'), []);
  entry.origin.ref = 'SL-999';
  assert.ok(validateModel(model).some((f) => f.rule === 'T09' && /unknown shortcut origin "SL-999"/.test(f.message)));
});

test('CLI: ppc shortcuts lists them with a count; --json; --propose-debt --only', (t) => {
  const r = project(t);
  const run = (...args) => spawnSync('node', [CLI, 'shortcuts', ...args], { cwd: r.dir, encoding: 'utf8' });
  const text = run('SL-002');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^src\/cache\.ts:2 +in-memory cache -> move to Redis past one instance$/m);
  assert.match(text.stdout, /^migrations\/002\.sql:2 +no index -> no trigger named$/m);
  assert.match(text.stdout, /^3 shortcuts, 1 with no trigger\.$/m);
  assert.equal(JSON.parse(run('SL-002', '--json').stdout).length, 3);
  const none = run('SL-003');
  assert.match(none.stdout, /No shortcut was added by SL-003\./);
  const made = run('SL-002', '--propose-debt', '--only', 'src/cache.ts:2,migrations/002.sql:2');
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /Proposed: DEBT-BE-\d{3} \(backend, 1 shortcut\), DEBT-DB-\d{3} \(database, 1 shortcut\)/);
  const bad = run('SL-002', '--propose-debt', '--only', 'x.ts:1');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /x\.ts:1 is not a shortcut SL-002 added/);
});
