import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { askFor, renderDecision } from '../src/decisions.mjs';
import { reread, start, stop } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-12, from the trial with real chats: `ppc reread --all` rewrote the file of a slice another chat was building,
// and that chat met a conflict in it when it brought the main branch in.

const BP = '.architect/blueprint.yaml';
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const slice = (dir, id) => loadProject(dir).slices.find((s) => s.data.id === id).data;
const next = (dir, ...flags) => spawnSync('node', [CLI, 'next', dir, ...flags], { encoding: 'utf8' }).stdout;

/** SL-001 in progress in a second worktree, and the design raised to revision 2 in the main folder, not committed yet. */
function designMoved(t) {
  const r = repo(t);
  start(r.dir, 'SL-001');
  stop(r.dir, 'SL-001');
  r.commit('chore: records', {});
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const second = join(base, 'second');
  r.git('worktree', 'add', '-q', '-b', 'second', second);
  start(second, 'SL-001');
  writeFileSync(join(r.dir, BP), readFileSync(join(r.dir, BP), 'utf8').replace(/^revision: 1$/m, 'revision: 2'));
  return { main: r.dir, second };
}

test('reread --all leaves out a slice in progress in another worktree, which brings the main branch in without a conflict and rereads its own', (t) => {
  const { main, second } = designMoved(t);
  const result = reread(main, { all: true, by: 'owner' });
  assert.ok(result.reread.includes('SL-002') && !result.reread.includes('SL-001'), JSON.stringify(result));
  assert.deepEqual(result.elsewhere, [{ slice: 'SL-001', status: 'in_progress', folder: second }]);
  assert.equal(slice(main, 'SL-001').blueprint_revision, 1);
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'docs(design): revision 2');

  git(second, 'merge', '--autostash', '--no-edit', 'main');
  assert.doesNotMatch(git(second, 'status', '--porcelain'), /^(UU|AA)/m);
  assert.equal(slice(second, 'SL-001').status, 'in_progress');
  assert.deepEqual(reread(second, { all: true, by: 'owner' }).reread, ['SL-001'], 'in its own folder it is reread as always');
  assert.deepEqual(validateModel(loadProject(second)).filter((f) => f.severity === 'error'), []);
});

test('naming it is refused with its folder, and so is --all when nothing else is behind', (t) => {
  const { main, second } = designMoved(t);
  const refused = (e) => e.message.includes('SL-001') && e.message.includes(second);
  assert.throws(() => reread(main, { ids: ['SL-002', 'SL-001'], by: 'owner' }), refused);
  assert.equal(slice(main, 'SL-002').blueprint_revision, 1, 'nothing was done');
  reread(main, { all: true, by: 'owner' });
  assert.throws(() => reread(main, { all: true, by: 'owner' }), refused);
});

test('next, the card and the question do not put it to the person here', (t) => {
  const { main, second } = designMoved(t);
  const note = () => JSON.parse(next(main, '--json')).changes.find((c) => c.command === 'ppc reread --all');
  assert.match(note().what, /SL-002/);
  assert.doesNotMatch(note().what, /SL-001/);
  const card = renderDecision(loadProject(main), 'reread');
  assert.doesNotMatch(card.split('\n').find((l) => l.includes('Slices behind')), /SL-001/);
  assert.ok(card.includes(`SL-001 is in progress in ${second}`), card);
  const { question } = askFor(loadProject(main), 'reread').questions[0];
  assert.match(question, /SL-002/);
  assert.doesNotMatch(question, /SL-001/);
  reread(main, { all: true, by: 'owner' });
  assert.equal(note(), undefined);
  assert.equal(askFor(loadProject(main), 'reread'), null);
});

test('a slice closed in another worktree is left out too', (t) => {
  const { main, second } = designMoved(t);
  const file = join(second, loadProject(second).slices.find((s) => s.data.id === 'SL-001').file);
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^status: .*$/m, 'status: done'));
  const result = reread(main, { all: true, by: 'owner' });
  assert.equal(result.elsewhere[0].status, 'done');
  assert.ok(!result.reread.includes('SL-001'), JSON.stringify(result));
  assert.equal(slice(main, 'SL-001').blueprint_revision, 1);
});

test('with one worktree the answer is as it was', (t) => {
  const r = repo(t);
  writeFileSync(join(r.dir, BP), readFileSync(join(r.dir, BP), 'utf8').replace(/^revision: 1$/m, 'revision: 2'));
  assert.deepEqual(Object.keys(reread(r.dir, { all: true, by: 'owner' })), ['revision', 'reread']);
});
