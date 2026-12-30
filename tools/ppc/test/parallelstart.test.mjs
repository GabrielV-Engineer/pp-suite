import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { propose as proposeFrom } from '../src/parallel.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';

// docs/parallel-plan.md, PAR-10: which slices can go together, and a folder of its own for each. Real worktrees throughout.

const ppc = (dir, ...args) => spawnSync('node', [CLI, ...args], { cwd: dir, encoding: 'utf8' });
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const propose = (dir) => JSON.parse(ppc(dir, 'parallel', '--json').stdout);
const SECRET = 'S3CR3T-value-that-must-not-show';

/**
 * The example in a folder of its own, so its worktrees land beside it: SL-003 (frontend), SL-004 (backend), SL-006 (database) and SL-005 (frontend
 * and backend) wait for nothing, SL-007 waits for SL-003 and SL-002 for SL-001. `pace` null leaves the project manual.
 */
function project(t, { pace = 'assisted', files = {}, ignore = '' } = {}) {
  const r = repo(t);
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-par-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, 'app');
  renameSync(r.dir, dir);
  const slices = join(dir, '.sddpp/slices');
  const free = { 'SL-003': '[frontend]', 'SL-004': '[backend]', 'SL-005': '[frontend, backend]', 'SL-006': '[database]' };
  for (const f of readdirSync(slices)) {
    const components = free[f.slice(0, 6)];
    if (components) writeFileSync(join(slices, f), readFileSync(join(slices, f), 'utf8').replace(/^components: .*$/m, `components: ${components}`).replace(/^depends_on: .*$/m, 'depends_on: []'));
  }
  if (pace) writeFileSync(join(dir, '.sddpp/parallel.yaml'), `pace: ${pace}\ndecided_by: Owner\ndecided_on: 2026-12-30\n`);
  writeFileSync(join(dir, '.gitignore'), `.sddpp/answers.jsonl\n.sddpp/uses.jsonl\n${ignore}`);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'plan');
  assert.deepEqual(validateModel(loadProject(dir)).filter((f) => f.severity === 'error'), []);
  return { dir, base, folder: (id) => join(base, `app-${id}`) };
}
const setting = (dir, lines) => {
  writeFileSync(join(dir, '.sddpp/parallel.yaml'), `${readFileSync(join(dir, '.sddpp/parallel.yaml'), 'utf8')}${lines}\n`);
  git(dir, 'commit', '-qam', 'setting');
};
const branches = (dir) => git(dir, 'branch', '--format=%(refname:short)').split('\n').sort();

// ── which slices ──────────────────────────────────────────────────

test('proposes slices that wait for nothing and share no component, and shows apart the ones that share one', (t) => {
  const { dir } = project(t);
  const p = propose(dir);
  assert.equal(p.group[0], 'SL-001', 'the approved one goes first');
  assert.deepEqual(p.group, ['SL-001'], 'SL-001 touches all three components');
  assert.deepEqual(p.shared.find((s) => s.slice === 'SL-003').with, [{ slice: 'SL-001', components: ['frontend'] }]);
  assert.ok(!p.shared.some((s) => ['SL-002', 'SL-007', 'SL-008'].includes(s.slice)), 'what waits for another slice is not there at all');
  assert.equal(git(dir, 'status', '--porcelain'), '', 'it only reads');
});

test('at most three at once, counting the ones already open', (t) => {
  const { dir, folder } = project(t);
  const s1 = join(dir, '.sddpp/slices', readdirSync(join(dir, '.sddpp/slices')).find((f) => f.startsWith('SL-001')));
  writeFileSync(s1, readFileSync(s1, 'utf8').replace(/^status: ready$/m, 'status: planned').replace(/^approved_by: .*\n/m, '').replace(/^(components: .*)$/m, '$1\ndepends_on: [SL-003]'));
  git(dir, 'commit', '-qam', 'SL-001 waits');
  assert.deepEqual(propose(dir).group, ['SL-003', 'SL-004', 'SL-006']);
  assert.equal(ppc(dir, 'parallel', 'start', 'SL-003', 'SL-004').status, 0);
  const p = propose(dir);
  assert.deepEqual(p.open.map((o) => [o.slice, o.folder, o.status]), [['SL-003', folder('SL-003'), 'prepared'], ['SL-004', folder('SL-004'), 'prepared']]);
  assert.deepEqual(p.group, ['SL-006']);
  assert.ok(!p.shared.some((s) => ['SL-003', 'SL-004'].includes(s.slice)), 'one that has its folder is not offered again');
  assert.equal(ppc(dir, 'parallel', 'start', 'SL-006').status, 0);
  assert.deepEqual(propose(dir).group, []);
  const r = ppc(dir, 'parallel', 'start', 'SL-005');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /three/);
  assert.equal(existsSync(folder('SL-005')), false);
});

test('ppc next names the group in the other paces, and says the same as before in the manual one', (t) => {
  const { dir } = project(t, { pace: null });
  assert.doesNotMatch(ppc(dir, 'next').stdout, /ppc parallel/);
  assert.ok(!('parallel' in JSON.parse(ppc(dir, 'next', '--json').stdout)));
  assert.equal(ppc(dir, 'parallel', 'start', 'SL-003').status, 1);
  const other = project(t);
  ppc(other.dir, 'parallel', 'start', 'SL-003');
  assert.match(ppc(other.dir, 'next').stdout, /ppc parallel start SL-004 SL-006/);
  assert.deepEqual(JSON.parse(ppc(other.dir, 'next', '--json').stdout).parallel.group, ['SL-004', 'SL-006']);
});

test('five slices that share nothing are still three at once', () => {
  const slices = [1, 2, 3, 4, 5].map((n) => ({ data: { id: `SL-00${n}`, status: 'planned', components: [`c${n}`] } }));
  assert.deepEqual(proposeFrom({ root: tmpdir(), slices }).group, ['SL-001', 'SL-002', 'SL-003']);
});

// ── the folder ────────────────────────────────────────────────────

test('start makes a folder beside the project for each slice, on its branch from the local main', (t) => {
  const { dir, folder } = project(t);
  const r = ppc(dir, 'parallel', 'start', 'SL-003', 'SL-004');
  assert.equal(r.status, 0, r.stderr);
  for (const id of ['SL-003', 'SL-004']) {
    assert.equal(git(folder(id), 'branch', '--show-current'), `slice/${id}`);
    assert.equal(git(folder(id), 'rev-parse', 'HEAD'), git(dir, 'rev-parse', 'main'));
    assert.equal(git(folder(id), 'status', '--porcelain'), '');
    assert.ok(r.stdout.includes(folder(id)) && r.stdout.includes(`/pp ${id}`), r.stdout);
  }
  assert.equal(git(dir, 'status', '--porcelain'), '', 'the main folder stays clean');
  assert.equal(loadProject(folder('SL-003')).slices.find((s) => s.data.id === 'SL-003').data.status, 'planned', 'it approves nothing');
});

test('the main folder no longer offers a slice that has its folder, and the folder itself can start it', (t) => {
  const { dir, folder } = project(t);
  ppc(dir, 'parallel', 'start', 'SL-001');
  assert.match(ppc(dir, 'start', 'SL-001').stderr, new RegExp(`${basename(folder('SL-001'))}`));
  assert.doesNotMatch(ppc(dir, 'next').stdout, /ppc start SL-001/);
  const r = ppc(folder('SL-001'), 'start', 'SL-001');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(propose(dir).open[0].status, 'in_progress');
});

test('it refuses, and makes nothing, when a slice cannot go', (t) => {
  const { dir, base } = project(t);
  const before = branches(dir);
  const refused = (args, message) => {
    const r = ppc(dir, 'parallel', 'start', ...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, message);
    assert.deepEqual(readdirSync(base), ['app'], `${args}: no folder`);
    assert.deepEqual(branches(dir), before, `${args}: no branch`);
  };
  refused(['SL-002'], /waits for SL-001/);
  refused(['SL-003', 'SL-007'], /SL-007 waits for SL-003/);
  refused(['SL-999'], /SL-999/);
  refused(['SL-003', 'SL-003'], /twice/);
  refused([], /name the slices/);
  refused(['SL-003', 'SL-004', 'SL-005', 'SL-006'], /three/);
});

test('it refuses in the manual pace, outside the main folder and outside the main branch', (t) => {
  const { dir, folder } = project(t);
  assert.equal(ppc(dir, 'parallel', 'start', 'SL-003').status, 0);
  const there = ppc(folder('SL-003'), 'parallel', 'start', 'SL-004');
  assert.equal(there.status, 1);
  assert.ok(there.stderr.includes(dir), there.stderr);
  git(dir, 'switch', '-qc', 'other');
  assert.match(ppc(dir, 'parallel', 'start', 'SL-004').stderr, /main branch/);
  git(dir, 'switch', '-q', 'main');
  git(dir, 'rm', '-q', '.sddpp/parallel.yaml');
  git(dir, 'commit', '-qm', 'manual again');
  assert.match(ppc(dir, 'parallel', 'start', 'SL-004').stderr, /manual/);
  assert.equal(existsSync(folder('SL-004')), false);
});

test('it refuses while the design, the plan or the guard have changes the new folder would lack', (t) => {
  const { dir, base } = project(t, { files: { '.claude/settings.json': '{}\n' } });
  for (const path of ['.architect/blueprint.yaml', '.sddpp/debt.yaml', '.claude/settings.json']) {
    const file = join(dir, path);
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, `${text}\n`);
    const r = ppc(dir, 'parallel', 'start', 'SL-003');
    assert.equal(r.status, 1, path);
    assert.ok(r.stderr.includes(path), r.stderr);
    writeFileSync(file, text);
  }
  mkdirSync(join(dir, '.specify'));
  writeFileSync(join(dir, '.specify/events.py'), 'x');
  assert.match(ppc(dir, 'parallel', 'start', 'SL-003').stderr, /\.specify\/events\.py/);
  assert.deepEqual(readdirSync(base), ['app']);
});

test('a folder or a branch that is already there is not touched', (t) => {
  const { dir, folder } = project(t);
  mkdirSync(folder('SL-003'));
  writeFileSync(join(folder('SL-003'), 'mine.txt'), 'mine');
  assert.match(ppc(dir, 'parallel', 'start', 'SL-003').stderr, /already/);
  assert.equal(readFileSync(join(folder('SL-003'), 'mine.txt'), 'utf8'), 'mine');
  mkdirSync(folder('SL-006'));
  assert.match(ppc(dir, 'parallel', 'start', 'SL-006').stderr, /already/, 'not even an empty one');
  assert.deepEqual(readdirSync(folder('SL-006')), []);
  git(dir, 'branch', 'slice/SL-004');
  assert.match(ppc(dir, 'parallel', 'start', 'SL-004').stderr, /slice\/SL-004/);
  assert.equal(existsSync(folder('SL-004')), false);
});

test('a project that is a folder of its repository gets the whole repository, and is told its own folder in it', (t) => {
  const { dir, base } = project(t);
  const repoDir = join(base, 'mono');
  mkdirSync(repoDir);
  renameSync(dir, join(repoDir, 'app'));
  renameSync(join(repoDir, 'app/.git'), join(repoDir, '.git'));
  git(repoDir, 'add', '-A');
  git(repoDir, 'commit', '-qm', 'moved');
  const r = ppc(join(repoDir, 'app'), 'parallel', 'start', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(join(base, 'mono-SL-003/app')), r.stdout);
  assert.ok(existsSync(join(base, 'mono-SL-003/app/.sddpp')));
});

// ── what git leaves out ───────────────────────────────────────────

test('.worktreeinclude says which ignored files to copy; their names are printed and never their content', (t) => {
  const { dir, folder } = project(t, { ignore: '.env*\nlocal/\n', files: { '.worktreeinclude': '.env\nlocal/\nREADME.txt\n', 'README.txt': 'tracked' } });
  writeFileSync(join(dir, '.env'), `KEY=${SECRET}\n`);
  chmodSync(join(dir, '.env'), 0o600);
  writeFileSync(join(dir, '.env.other'), `KEY=${SECRET}2\n`);
  mkdirSync(join(dir, 'local/deep'), { recursive: true });
  writeFileSync(join(dir, 'local/deep/a b.txt'), SECRET);
  const r = ppc(dir, 'parallel', 'start', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(folder('SL-003'), '.env'), 'utf8'), `KEY=${SECRET}\n`);
  assert.equal(statSync(join(folder('SL-003'), '.env')).mode & 0o777, 0o600);
  assert.ok(existsSync(join(folder('SL-003'), 'local/deep/a b.txt')));
  assert.equal(existsSync(join(folder('SL-003'), '.env.other')), false);
  assert.match(r.stdout, /\.env\b/);
  assert.match(r.stdout, /\.env\.other/, 'an ignored .env file nobody listed is named, since its lack breaks tests');
  assert.ok(!(r.stdout + r.stderr).includes('S3CR3T'));
  assert.equal(git(folder('SL-003'), 'status', '--porcelain'), '');
});

test("a person's answers are never copied, nor a link that leaves the project", (t) => {
  const { dir, base, folder } = project(t, { ignore: 'out\nup\nin\n', files: { '.worktreeinclude': '.sddpp/\n*.jsonl\nout\nup\nin\n', 'data.txt': 'x' } });
  writeFileSync(join(dir, '.sddpp/answers.jsonl'), '{"id":"a","command":"ppc approve SL-003"}\n');
  writeFileSync(join(base, 'outside.txt'), SECRET);
  symlinkSync(join(base, 'outside.txt'), join(dir, 'out'));
  symlinkSync('../outside.txt', join(dir, 'up'));
  symlinkSync('data.txt', join(dir, 'in'));
  const r = ppc(dir, 'parallel', 'start', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(folder('SL-003'), '.sddpp/answers.jsonl')), false);
  assert.equal(lstatSync(join(folder('SL-003'), 'out'), { throwIfNoEntry: false }), undefined);
  assert.equal(lstatSync(join(folder('SL-003'), 'up'), { throwIfNoEntry: false }), undefined);
  assert.match(r.stdout, /leaves the project: out, up\n/);
  assert.equal(readFileSync(join(folder('SL-003'), 'in'), 'utf8'), 'x');
});

// ── dependencies, port and database ───────────────────────────────

test('a lock file with nobody having said how to install stops it first, and ppc ask install offers the command', (t) => {
  const { dir, base } = project(t, { files: { 'package-lock.json': '{}', 'ui/pnpm-lock.yaml': '' } });
  const r = ppc(dir, 'parallel', 'start', 'SL-003');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /ppc ask install/);
  assert.deepEqual(readdirSync(base), ['app']);
  const labels = JSON.parse(ppc(dir, 'ask', 'install').stdout).questions[0].options.map((o) => o.label);
  assert.ok(labels.some((l) => l.endsWith(' — ppc pace --install "npm ci && (cd ui && pnpm install --frozen-lockfile)"')), labels.join('\n'));
  assert.ok(labels.some((l) => l.endsWith(' — ppc pace --no-install')));
  assert.equal(ppc(dir, 'pace', '--no-install').status, 0);
  // the answer needs no commit first: the main folder's file is the one that is read
  assert.equal(ppc(dir, 'parallel', 'start', 'SL-003').status, 0);
});

test('install and prepare run in the new folder, with its number, and what they print is kept out of the output', (t) => {
  const { dir, folder } = project(t, { ignore: 'made*\n', files: { 'setup.sh': `echo ${SECRET}; echo "$PP_FOLDER_NUMBER $PP_SLICE $PP_MAIN_FOLDER" > made-prepare\n` } });
  setting(dir, 'install: echo done > made-install\nprepare: sh setup.sh');
  const r = ppc(dir, 'parallel', 'start', 'SL-003', 'SL-004');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(folder('SL-003'), 'made-install'), 'utf8').trim(), 'done');
  assert.equal(readFileSync(join(folder('SL-003'), 'made-prepare'), 'utf8').trim(), `1 SL-003 ${dir}`);
  assert.equal(readFileSync(join(folder('SL-004'), 'made-prepare'), 'utf8').trim(), `2 SL-004 ${dir}`);
  assert.ok(!(r.stdout + r.stderr).includes('S3CR3T'));
  assert.doesNotMatch(r.stdout, /share the ports/);
});

test('with nothing declared it warns that the folders share ports and local databases', (t) => {
  const { dir } = project(t);
  assert.match(ppc(dir, 'parallel', 'start', 'SL-003').stdout, /share the ports/);
  setting(dir, 'prepare: false');
  assert.doesNotMatch(ppc(dir, 'parallel', 'start', 'SL-004').stdout, /share the ports/);
});

test('an install that fails keeps the folder, says where its output is, lets the others go on, and start again finishes it', (t) => {
  const { dir, folder } = project(t, { files: { 'install.sh': `echo ${SECRET}; echo ${SECRET} >&2; test -e ../go || test $PP_SLICE = SL-004\n` } });
  setting(dir, 'install: sh install.sh');
  const r = ppc(dir, 'parallel', 'start', 'SL-003', 'SL-004');
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /SL-003.*install/);
  assert.ok(!(r.stdout + r.stderr).includes('S3CR3T'), 'what a failed command printed is not shown');
  const log = /\S+install\.log/.exec(r.stderr)[0];
  assert.ok(readFileSync(log, 'utf8').includes(SECRET) && (statSync(log).mode & 0o077) === 0, 'it is in a file only the person can read');
  assert.ok(existsSync(folder('SL-003')) && existsSync(folder('SL-004')));
  assert.equal(propose(dir).open.find((o) => o.slice === 'SL-003').ready, false);
  assert.equal(propose(dir).open.find((o) => o.slice === 'SL-004').ready, true);
  writeFileSync(join(dirname(dir), 'go'), '');
  const again = ppc(dir, 'parallel', 'start', 'SL-003');
  assert.equal(again.status, 0, again.stderr);
  assert.equal(propose(dir).open.find((o) => o.slice === 'SL-003').ready, true);
  assert.match(ppc(dir, 'parallel', 'start', 'SL-003').stderr, /already/, 'once ready, it is not prepared again');
});

// ── the settings ──────────────────────────────────────────────────

test('ppc pace keeps install and prepare when the pace changes, and refuses a command the shell would change on the way', (t) => {
  const { dir } = project(t, { pace: null });
  assert.equal(ppc(dir, 'pace', '--install', 'npm ci && (cd ui && npm ci)').status, 0);
  assert.equal(ppc(dir, 'pace', '--prepare', 'sh scripts/folder.sh').status, 0);
  assert.equal(ppc(dir, 'pace', 'assisted').status, 0);
  const now = JSON.parse(ppc(dir, 'pace', '--json').stdout);
  assert.deepEqual([now.pace, now.install, now.prepare], ['assisted', 'npm ci && (cd ui && npm ci)', 'sh scripts/folder.sh']);
  assert.equal(ppc(dir, 'pace', '--no-prepare').status, 0);
  assert.equal(JSON.parse(ppc(dir, 'pace', '--json').stdout).prepare, false);
  for (const bad of ['echo "x"', 'echo $HOME', 'echo `id`', 'a\nb', '', '!x', 'a\\b']) assert.equal(ppc(dir, 'pace', '--prepare', bad).status, 1, JSON.stringify(bad));
  assert.equal(JSON.parse(ppc(dir, 'pace', '--json').stdout).prepare, false);
});

test('ppc ask prepare puts the exact command to the person', (t) => {
  const { dir } = project(t);
  const labels = JSON.parse(ppc(dir, 'ask', 'prepare', '--command', 'sh scripts/folder.sh').stdout).questions[0].options.map((o) => o.label);
  assert.ok(labels[0].endsWith(' — ppc pace --prepare "sh scripts/folder.sh"'), labels[0]);
  assert.equal(ppc(dir, 'ask', 'prepare', '--command', 'echo $X').status, 1);
});
