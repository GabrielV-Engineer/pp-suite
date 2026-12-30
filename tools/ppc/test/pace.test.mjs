import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-31: how much of the parallel work pp-suite does, in one file and with one command.

const FILE = '.sddpp/parallel.yaml';
const ppc = (dir, ...args) => spawnSync('node', [CLI, ...args], { cwd: dir, encoding: 'utf8' });
const json = (dir) => JSON.parse(ppc(dir, 'pace', '--json').stdout);

function twoFolders(t) {
  const r = repo(t);
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const second = join(base, 'second');
  r.git('worktree', 'add', '-q', '-b', 'second', second);
  return { ...r, main: r.dir, second };
}

test('a project that never chose a pace is manual, and reading it writes nothing', (t) => {
  const { dir, git } = repo(t);
  const r = ppc(dir, 'pace');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Pace: manual/);
  assert.deepEqual(json(dir), { pace: 'manual', chosen: false });
  assert.equal(git('status', '--porcelain'), '');
  assert.deepEqual(validateModel(loadProject(dir)).filter((f) => f.file === FILE), []);
});

test('ppc pace <pace> records it with who and when, in a file the contract accepts', (t) => {
  const { dir } = repo(t);
  const r = ppc(dir, 'pace', 'assisted', '--by', 'Owner');
  assert.equal(r.status, 0, r.stderr);
  const saved = parse(readFileSync(join(dir, FILE), 'utf8'));
  assert.equal(saved.pace, 'assisted');
  assert.equal(saved.decided_by, 'Owner');
  assert.match(String(saved.decided_on), /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(json(dir), { pace: 'assisted', chosen: true, decided_by: 'Owner', decided_on: saved.decided_on });
  assert.deepEqual(validateModel(loadProject(dir)).filter((f) => f.file === FILE), []);
  ppc(dir, 'pace', 'manual');
  assert.equal(json(dir).pace, 'manual');
  assert.equal(json(dir).decided_by, 'Test', 'without --by, the git user.name');
});

test('a word that is not a pace changes nothing', (t) => {
  const { dir } = repo(t);
  for (const args of [['fast'], ['Automatic'], ['assisted', 'automatic']]) {
    const r = ppc(dir, 'pace', ...args);
    assert.notEqual(r.status, 0, args.join(' '));
    assert.match(r.stderr, /manual, assisted, automatic/);
  }
  assert.equal(existsSync(join(dir, FILE)), false);
});

test('choosing the pace it already has writes nothing', (t) => {
  const { dir } = repo(t);
  assert.match(ppc(dir, 'pace', 'manual').stdout, /already manual/);
  assert.equal(existsSync(join(dir, FILE)), false);
});

test('a broken file is an error of the contract, is never read as a faster pace, and is not overwritten', (t) => {
  const { dir, write } = repo(t);
  for (const text of ['pace: turbo\ndecided_by: x\ndecided_on: 2026-12-30\n', 'pace: automatic\n', 'pace: automatic\ndecided_by: x\ndecided_on: 2026-12-30\nspeed: 9\n', 'pace: [\n', '']) {
    write({ [FILE]: text });
    assert.ok(validateModel(loadProject(dir)).some((f) => f.file === FILE && f.severity === 'error'), JSON.stringify(text));
    const r = ppc(dir, 'pace', '--json');
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).pace, 'manual');
    assert.match(r.stderr, /parallel\.yaml/);
    assert.equal(ppc(dir, 'pace', 'assisted').status, 1);
    assert.equal(readFileSync(join(dir, FILE), 'utf8'), text);
  }
});

test('the main folder says the pace: another worktree reads it there, and cannot give itself another', (t) => {
  const { main, second } = twoFolders(t);
  ppc(main, 'pace', 'assisted');
  assert.equal(json(second).pace, 'assisted');
  writeFileSync(join(second, FILE), 'pace: automatic\ndecided_by: x\ndecided_on: 2026-12-30\n');
  assert.equal(json(second).pace, 'assisted', 'the file of a slice branch does not count');
  const r = ppc(second, 'pace', 'manual');
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes(realpathSync(main)), r.stderr);
  assert.equal(json(main).pace, 'assisted');
});

test('ppc ask pace offers the other paces, each with its exact command', (t) => {
  const { dir } = repo(t);
  const labels = () => JSON.parse(ppc(dir, 'ask', 'pace').stdout).questions[0].options.map((o) => o.label);
  const commands = () => labels().filter((l) => l.includes(' — ')).map((l) => l.split(' — ')[1]);
  assert.deepEqual(commands(), ['ppc pace assisted', 'ppc pace automatic']);
  ppc(dir, 'pace', 'automatic');
  assert.deepEqual(commands(), ['ppc pace manual', 'ppc pace assisted']);
  assert.equal(labels().length, 3, 'and one that changes nothing');
});

test('the manual and assisted paces do not change what ppc next says to a single chat', (t) => {
  const { dir } = repo(t);
  const before = ppc(dir, 'next').stdout;
  for (const pace of ['assisted', 'manual']) {
    ppc(dir, 'pace', pace);
    assert.equal(ppc(dir, 'next').stdout, before, pace);
  }
});
