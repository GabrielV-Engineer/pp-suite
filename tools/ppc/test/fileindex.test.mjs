import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { repo, EXAMPLE, CLI } from './helpers.mjs';
import { loadProject } from '../src/load.mjs';
import { renderDecision } from '../src/decisions.mjs';
import { filesOf, CARD_FILES } from '../src/fileindex.mjs';

// The files that already exist in the components a slice touches, so the agent sees what is there before it writes (docs/how-it-works.md).

const SL001 = '.sddpp/slices/SL-001-deployable-skeleton.md';
const building = (r) => r.write({
  [SL001]: readFileSync(join(r.dir, SL001), 'utf8').replace(/^status: ready$/m, 'status: in_progress\nphase: build\nmode: light'),
  '.sddpp/active.json': '{"slice":"SL-001","phase":"build"}\n',
});
const CODE = {
  'src/server.ts': 'export const start = () => 1;\n',
  'src/db.ts': 'export const open = () => 1;\n',
  'src/util/dates.ts': 'export const formatDue = (d) => d;\n',
  'src/server.test.ts': 'test\n',
  'migrations/001.sql': 'create table t (id int);\n',
  'public/index.html': '<p></p>\n',
  'package-lock.json': '{}\n',
};

test('filesOf: the code of each component from git, without tests, generated files or bookkeeping; a file two components claim is in both', (t) => {
  const r = repo(t);
  r.commit('code', CODE);
  const model = loadProject(r.dir);
  const files = filesOf(r.dir, model, ['backend', 'database']);
  assert.deepEqual(files.map((f) => [f.file, f.components]), [
    ['migrations/001.sql', ['database']],
    ['src/db.ts', ['backend', 'database']],
    ['src/server.ts', ['backend']],
    ['src/util/dates.ts', ['backend']],
  ]);
  assert.ok(files.every((f) => f.description === null));
  assert.deepEqual(filesOf(r.dir, model, ['frontend']).map((f) => f.file), ['public/index.html']);
  assert.deepEqual(filesOf(r.dir, model, []), []);
});

test('filesOf: a description is taken from the shared copy or from the clone, the clone winning; a broken file is ignored', (t) => {
  const r = repo(t);
  r.commit('code', CODE);
  r.write({
    '.sddpp/map/descriptions/files/src/db.ts.json': JSON.stringify({ name: 'Database', description: 'Opens the SQLite file.' }),
    '.sddpp/map/descriptions/files/src/server.ts.json': JSON.stringify({ name: 'Server', description: 'Old text.' }),
    'floorplan/descriptions/backend.json': JSON.stringify({ files: { 'src/server.ts': { name: 'Server', description: 'Starts the HTTP server.' }, 'src/util/dates.ts': { name: '', description: '' } } }),
    'floorplan/descriptions/broken.json': '{ not json',
  });
  const by = Object.fromEntries(filesOf(r.dir, loadProject(r.dir), ['backend']).map((f) => [f.file, f.description]));
  assert.deepEqual(by, { 'src/db.ts': 'Opens the SQLite file.', 'src/server.ts': 'Starts the HTTP server.', 'src/util/dates.ts': null });
});

test('filesOf: outside a git repository there is no list, and the card says nothing about files', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-nogit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(EXAMPLE, dir, { recursive: true });
  const model = loadProject(dir);
  assert.equal(filesOf(dir, model, ['backend']), null);
});

test('card: a slice in progress lists the existing files of its components, with their descriptions; one not started does not', (t) => {
  const r = repo(t);
  r.commit('code', CODE);
  r.write({ 'floorplan/descriptions/backend.json': JSON.stringify({ files: { 'src/util/dates.ts': { name: 'Dates', description: 'Formats due dates.' } } }) });
  assert.doesNotMatch(renderDecision(loadProject(r.dir), 'SL-001'), /Existing files/);
  building(r);
  const card = renderDecision(loadProject(r.dir), 'SL-001');
  assert.match(card, /Existing files: +5 in frontend, backend, database\. Reuse what does the job before writing new code\n/);
  assert.match(card, /\n {6}- src\/util\/dates\.ts — Formats due dates\.\n/);
  assert.match(card, /\n {6}- src\/server\.ts\n/);
  assert.match(card, /\n {6}- public\/index\.html\n/);
  assert.doesNotMatch(card, /server\.test\.ts|package-lock/);
});

test(`card: past ${CARD_FILES} files it lists folders with a count, and ppc show --files lists every file`, (t) => {
  const r = repo(t);
  const many = Object.fromEntries(Array.from({ length: CARD_FILES + 5 }, (_, i) => [`src/routes/r${String(i).padStart(2, '0')}.ts`, `export const r${i} = 1;\n`]));
  r.commit('code', { ...CODE, ...many });
  building(r);
  const card = renderDecision(loadProject(r.dir), 'SL-001');
  assert.match(card, /Existing files: +35 in frontend, backend, database\./);
  assert.match(card, /\n {6}- src\/routes\/ \(30 files\)\n/);
  assert.match(card, /\n {6}- src\/ \(2 files\)\n/);
  assert.match(card, /ppc show SL-001 --files lists every file/);
  assert.doesNotMatch(card, /r07\.ts/);
  const all = spawnSync('node', [CLI, 'show', 'SL-001', '--files'], { cwd: r.dir, encoding: 'utf8' });
  assert.equal(all.status, 0, all.stderr);
  const lines = all.stdout.trim().split('\n');
  assert.equal(lines.length, 35);
  assert.ok(lines.includes('src/routes/r07.ts'));
  assert.ok(lines.includes('src/db.ts'));
});
