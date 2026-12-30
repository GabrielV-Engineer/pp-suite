import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkGit } from '../src/gitcheck.mjs';
import { approveSlice, finish, start, stop } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { MAP_MARKDOWN } from '../src/map.mjs';
import { startRedraw } from '../src/mapflow.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-14, from the trial with real chats: .sddpp/map/map.md, a generated file, conflicted when the main branch came
// in, and the slice waited for the person.

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ppc = (...args) => {
  const p = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
};

test('the redraw at the session start draws the page and leaves map.md, which git tracks, as it was', (t) => {
  const r = repo(t);
  ppc('map', r.dir);
  r.commit('chore: the map', {});
  start(r.dir, 'SL-001'); // the map would say so
  const before = readFileSync(join(r.dir, MAP_MARKDOWN), 'utf8');
  const spawned = [];
  assert.equal(startRedraw(r.dir, { spawnFn: (cmd, args) => spawned.push(args) }), true);
  const out = ppc(...spawned[0].slice(1));
  assert.match(out, /Interactive map written/);
  assert.equal(readFileSync(join(r.dir, MAP_MARKDOWN), 'utf8'), before);
  ppc('map', '--html', r.dir);
  assert.notEqual(readFileSync(join(r.dir, MAP_MARKDOWN), 'utf8'), before, 'asked for by name it still writes both');
});

test('two slices closed before either is merged: only map.md conflicts, and ppc map settles it', (t) => {
  const r = repo(t);
  const edit = (path, change) => writeFileSync(join(r.dir, path), change(readFileSync(join(r.dir, path), 'utf8')));
  edit('.architect/blueprint.yaml', (s) => (/^default_mode:/m.test(s) ? s : `${s}\ndefault_mode: light\n`));
  const two = loadProject(r.dir).slices.find((s) => s.data.id === 'SL-002');
  edit(two.file, (s) => s.replace(/^depends_on: .*\n/m, ''));
  if (two.data.status === 'planned') approveSlice(r.dir, 'SL-002', 'owner');
  r.commit('chore: settings', {});
  start(r.dir, 'SL-001');
  stop(r.dir, 'SL-001');
  ppc('map', r.dir);
  r.commit('chore: records', {});
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const second = join(base, 'second');
  r.git('worktree', 'add', '-q', '-b', 'second', second);
  for (const [dir, id, name] of [[r.dir, 'SL-001', 'a'], [second, 'SL-002', 'b']]) {
    start(dir, id);
    for (const path of [`backend/src/${name}.ts`, `tests/${name}.test.ts`]) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), `${name}\n`);
      git(dir, 'add', '--', path);
    }
    git(dir, 'commit', '-qm', `build(${id}): code`);
    finish(dir, id, { commits: [{ sha: git(dir, 'rev-parse', 'HEAD'), kind: 'build' }], tests_added: 1, decisions: [], debt_created: [], deviations: [] });
    ppc('map', dir); // what ppc finish does while the map is on
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', `chore(${id}): close slice`);
  }
  assert.throws(() => git(r.dir, 'merge', '--no-edit', 'second'));
  assert.equal(git(r.dir, 'diff', '--name-only', '--diff-filter=U'), MAP_MARKDOWN);
  ppc('map', r.dir);
  git(r.dir, 'add', MAP_MARKDOWN);
  git(r.dir, 'commit', '-q', '--no-edit');
  const text = readFileSync(join(r.dir, MAP_MARKDOWN), 'utf8');
  assert.doesNotMatch(text, /^[<=>]{7}/m);
  assert.match(text, / 2 done/);
  const model = loadProject(r.dir);
  assert.deepEqual([...validateModel(model), ...checkGit(model, r.dir)].filter((f) => f.severity === 'error'), []);
});

test('/pp-audit settles a conflict of the map by itself, and stops for any other', () => {
  const text = readFileSync(fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-cycle/commands/audit.md', import.meta.url)), 'utf8').replace(/\s+/g, ' ');
  const [first, last] = [text.slice(text.indexOf('**The main branch first.**'), text.indexOf(' 2. Identify')), text.slice(text.indexOf('**Back to the main branch**'))];
  assert.match(first, /conflict.{0,80}`\.sddpp\/map\/map\.md`.{0,120}`ppc map`/);
  assert.match(first, /any other file.{0,40}stop and tell the person/);
  assert.match(last, /conflict, do as in step 1/);
});
