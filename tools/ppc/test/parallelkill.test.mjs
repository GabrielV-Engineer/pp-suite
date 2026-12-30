import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI } from './helpers.mjs';
import { close, code, git, head, ppc, project, put } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-11: a join that is interrupted, and two at once.

test('killed at any point, the same command finishes it', (t) => {
  const p = project(t, { suite: 'test -e ../killed || { touch ../killed; kill -9 $(cut -d" " -f1 "$PP_MAIN_FOLDER/.git/sddpp/join.lock"); sleep 1; }' });
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  put(p.dir, { 'other.txt': 'x' });
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'other work');
  const base = head(p.dir);
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003').signal, 'SIGKILL', 'killed while the tests ran, its lock left behind');
  assert.equal(head(p.dir), base);
  // killed while main was being brought in with a conflict, and while it looked at the merge commit
  git(f, 'checkout', '-q', '--detach');
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(f), false);
});

test('killed after the join and before the folder went, the same command only clears up', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  put(f, { '.sddpp/ui-checks/SL-003/a.png': 'a', '.sddpp/ui-checks/SL-003/b.png': 'b' });
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003', '--keep-folder').status, 0);
  const joined = head(p.dir);
  assert.ok(existsSync(f));
  put(p.dir, { '.sddpp/ui-checks/SL-003/a.png': 'a' });
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(head(p.dir), joined);
  assert.deepEqual(readdirSync(join(p.dir, '.sddpp/ui-checks/SL-003')).sort(), ['a.png', 'b.png']);
  assert.equal(existsSync(f), false);
});

test('an unfinished merge that ppc started is undone, and one that somebody else started is not touched', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  close(f, 'SL-003', { ...code('SL-003'), 'shared.txt': 'slice\n' });
  put(p.dir, { 'shared.txt': 'main\n' });
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'other work');
  spawnSync('git', ['merge', 'main'], { cwd: f });
  const state = git(f, 'status', '--porcelain');
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003').status, 1);
  assert.equal(git(f, 'status', '--porcelain'), state, 'theirs');
  const record = join(git(f, 'rev-parse', '--absolute-git-dir'), 'sddpp/folder.json');
  writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')), joining: true }));
  assert.match(ppc(p.dir, 'parallel', 'finish', 'SL-003').stderr, /shared\.txt/);
  assert.equal(git(f, 'status', '--porcelain'), '', 'ours');
});

test('two at once: the second is told, and main gets one merge for each slice in the end', async (t) => {
  const p = project(t, { ids: ['SL-003', 'SL-004'], suite: 'sleep 3' });
  for (const id of ['SL-003', 'SL-004']) close(p.folder(id), id, code(id));
  const run = (id) => new Promise((done) => {
    const c = spawn('node', [CLI, 'parallel', 'finish', id], { cwd: p.dir });
    let err = '';
    c.stderr.on('data', (d) => (err += d));
    c.on('close', (status) => done({ id, status, err }));
  });
  const both = await Promise.all([run('SL-003'), run('SL-004')]);
  const lost = both.find((r) => r.status !== 0);
  assert.equal(both.filter((r) => r.status === 0).length, 1, JSON.stringify(both));
  assert.match(lost.err, /another/);
  assert.equal(ppc(p.dir, 'parallel', 'finish', lost.id).status, 0);
  assert.equal(git(p.dir, 'log', '--format=%s', 'main').split('\n').filter((s) => s.startsWith('merge(SL-')).length, 2);
});
