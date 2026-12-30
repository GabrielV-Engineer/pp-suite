import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { close, code, git, ppc, project, put } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-11: a joined slice's folder goes only when nothing in it would be lost.

test('a capture with a name main already has is kept beside it, and never over it', (t) => {
  const p = project(t);
  close(p.folder('SL-003'), 'SL-003', code('SL-003'));
  put(p.folder('SL-003'), { '.sddpp/ui-checks/SL-003/SCR-01.png': 'new' });
  put(p.dir, { '.sddpp/ui-checks/SL-003/SCR-01.png': 'old' });
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003').status, 0);
  const shots = join(p.dir, '.sddpp/ui-checks/SL-003');
  assert.equal(readFileSync(join(shots, 'SCR-01.png'), 'utf8'), 'old');
  assert.ok(readdirSync(shots).some((n) => n !== 'SCR-01.png' && readFileSync(join(shots, n), 'utf8') === 'new'));
});

test('an ignored file nobody can make again keeps the folder, by name; what an install makes does not', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  put(f, { 'local.db': 'mine', '.env': 'KEY=S3CR3T\n', 'node_modules/x/index.js': 'x' });
  put(p.dir, { '.env': 'KEY=S3CR3T\n' });
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /local\.db/);
  assert.doesNotMatch(r.stdout, /node_modules|\.env|S3CR3T/);
  assert.equal(readFileSync(join(f, 'local.db'), 'utf8'), 'mine');
  writeFileSync(join(f, '.env'), 'KEY=other\n');
  rmSync(join(f, 'local.db'));
  assert.match(ppc(p.dir, 'parallel', 'finish', 'SL-003').stdout, /\.env/, 'one that is no longer the same as in the main folder');
  assert.ok(existsSync(f));
  rmSync(join(f, '.env'));
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003').status, 0);
  assert.equal(existsSync(f), false);
});

test('the slice\'s own chat is told how to join it and the main folder to clear it up; nothing of this in the manual pace', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  const done = close(f, 'SL-003', code('SL-003'));
  const command = `cd "${p.dir}" && ppc parallel finish SL-003 --keep-folder`;
  assert.ok(done.merge.includes(command), done.merge);
  assert.equal(JSON.parse(ppc(f, 'next', '--json').stdout).command, command);
  assert.deepEqual(JSON.parse(ppc(p.dir, 'next', '--json').stdout).parallel.finish, ['SL-003']);
  assert.match(ppc(p.dir, 'next').stdout, /ppc parallel finish SL-003/);
  const file = join(p.dir, '.sddpp/parallel.yaml');
  const assisted = readFileSync(file, 'utf8');
  writeFileSync(file, 'pace: manual\ndecided_by: Owner\ndecided_on: 2026-12-30\n');
  assert.doesNotMatch(ppc(f, 'next').stdout, /parallel finish/);
  assert.doesNotMatch(ppc(p.dir, 'next').stdout, /parallel finish/);
  writeFileSync(file, assisted);
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003', '--keep-folder').status, 0);
  assert.equal(JSON.parse(ppc(f, 'next', '--json').stdout).kind, 'none', 'the chat has nothing left to do there');
});

test('a folder made by hand on the slice\'s branch is joined like the others', (t) => {
  const p = project(t, );
  const f = p.folder('SL-003');
  rmSync(join(git(f, 'rev-parse', '--absolute-git-dir'), 'sddpp'), { recursive: true });
  close(f, 'SL-003', code('SL-003'));
  put(f, { '.sddpp/ui-checks/SL-003/a.png': 'a' });
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(p.dir, '.sddpp/ui-checks/SL-003/a.png')));
  assert.equal(existsSync(f), false);
});

test('the caches a hook leaves do not hold the folder, and a link among the captures does', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  put(f, { '.specify/x/__pycache__/a.pyc': 'x' });
  mkdirSync(join(f, '.sddpp/ui-checks'), { recursive: true });
  symlinkSync('/etc/hostname', join(f, '.sddpp/ui-checks/link.png'));
  assert.match(ppc(p.dir, 'parallel', 'finish', 'SL-003').stdout, /link\.png/);
  assert.equal(existsSync(join(p.dir, '.sddpp/ui-checks/link.png')), false);
  rmSync(join(f, '.sddpp/ui-checks/link.png'));
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003').status, 0);
  assert.equal(existsSync(f), false);
});

test('tests that change files do not lose them: the slice is joined and its folder stays, by name', (t) => {
  const p = project(t, { suite: 'echo changed >> README.txt; echo new > report.txt', files: { 'README.txt': 'read me\n' } });
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /README\.txt.*report\.txt/);
  assert.equal(readFileSync(join(f, 'README.txt'), 'utf8'), 'read me\nchanged\n');
  assert.equal(readFileSync(join(p.dir, 'README.txt'), 'utf8'), 'read me\n');
});
