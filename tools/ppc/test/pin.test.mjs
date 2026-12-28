import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyDir, PIN_FILE, readPin, READY_MARK } from '../src/pin.mjs';
import { InstallError, makeCopy, plan, renderPlan } from '../src/install.mjs';

const PPC = fileURLToPath(new URL('..', import.meta.url));
const SUITE = fileURLToPath(new URL('../../../', import.meta.url)).replace(/\/$/, '');
const git = (cwd, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
const scratch = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-pin-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const write = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** A pp-suite with the real launcher and a command line that only says which version ran. */
function suite(dir, says) {
  mkdirSync(join(dir, 'tools/ppc/src'), { recursive: true });
  cpSync(join(PPC, 'bin'), join(dir, 'tools/ppc/bin'), { recursive: true });
  cpSync(join(PPC, 'src/pin.mjs'), join(dir, 'tools/ppc/src/pin.mjs'));
  write(join(dir, 'tools/ppc/package.json'), '{"type":"module"}\n');
  write(join(dir, '.gitignore'), 'node_modules/\n');
  write(join(dir, 'tools/ppc/src/cli.mjs'), `console.log(${JSON.stringify(says)}, process.argv.slice(2).join(' '));\n`);
  return dir;
}
const committed = (dir) => {
  if (!existsSync(join(dir, '.git'))) git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'version');
  return git(dir, 'rev-parse', 'HEAD');
};
const ready = (dir) => write(join(dir, READY_MARK), '{}');

/** The current pp-suite says "new"; the project is pinned to `sha`, whose copy says "old". */
function world(t, { sha = 'a'.repeat(40), copy = true } = {}) {
  const base = scratch(t);
  const home = join(base, 'home');
  const project = join(base, 'project');
  const current = suite(join(base, 'suite'), 'new');
  committed(current);
  write(join(project, PIN_FILE), `${sha}\n`);
  if (copy) ready(suite(copyDir(home, sha), 'old'));
  const ppc = (...args) => spawnSync(process.execPath, [join(current, 'tools/ppc/bin/ppc.mjs'), ...args], { cwd: project, encoding: 'utf8', env: { ...process.env, HOME: home } });
  return { base, home, project, current, sha, ppc };
}

// ── the launcher ─────────────────────────────────────────────────
test('launcher: a project with no version file runs the current ppc', (t) => {
  const w = world(t);
  rmSync(join(w.project, PIN_FILE));
  assert.equal(w.ppc('status').stdout, 'new status\n');
});

test('launcher: a pinned project runs the copy of its commit, with the same arguments', (t) => {
  const w = world(t);
  assert.equal(w.ppc('finish', 'SL-001', '--budget-reason', 'a b').stdout, 'old finish SL-001 --budget-reason a b\n');
});

test('launcher: init and help always run the current ppc, which is how a project moves forward', (t) => {
  const w = world(t);
  for (const args of [['init', '--apply', '--update'], ['help'], ['--help'], ['-h'], []]) assert.match(w.ppc(...args).stdout, /^new/, args.join(' '));
});

test('launcher: the project named as an argument decides, not the folder it is run from', (t) => {
  const w = world(t);
  const other = join(w.base, 'other');
  mkdirSync(join(other, '.sddpp'), { recursive: true });
  assert.match(w.ppc('validate', other).stdout, /^new/, 'the other project is not pinned');
  const from = spawnSync(process.execPath, [join(w.current, 'tools/ppc/bin/ppc.mjs'), 'validate', w.project], { cwd: other, encoding: 'utf8', env: { ...process.env, HOME: w.home } });
  assert.match(from.stdout, /^old/);
});

test('launcher: without the copy it refuses, says how to make it, and never runs another version', (t) => {
  const w = world(t, { copy: false });
  const r = w.ppc('check-git');
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /aaaaaaa/);
  assert.match(r.stderr, /ppc init --copy/);
});

test('launcher: a copy left half made (its dependencies are not installed) counts as missing', (t) => {
  const w = world(t, { copy: false });
  suite(copyDir(w.home, w.sha), 'old');
  assert.equal(w.ppc('check-git').status, 1);
});

test('launcher: the session hook shows the refusal instead of staying silent', (t) => {
  const w = world(t, { copy: false });
  const r = w.ppc('session', w.project);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /ppc init .*--copy/);
});

test('launcher: a version file that is not one commit is refused', (t) => {
  const w = world(t);
  for (const text of ['main\n', '', `${w.sha}\n${w.sha}\n`, '../../evil\n']) {
    write(join(w.project, PIN_FILE), text);
    const r = w.ppc('status');
    assert.equal(r.status, 1, JSON.stringify(text));
    assert.match(r.stderr, /ppc-version/);
  }
});

test('launcher: a checkout already at that commit, as in CI, runs itself; not when its code was changed', (t) => {
  const w = world(t, { copy: false });
  write(join(w.project, PIN_FILE), `${git(w.current, 'rev-parse', 'HEAD')}\n`);
  assert.match(w.ppc('status').stdout, /^new/);
  write(join(w.current, 'tools/ppc/src/extra.mjs'), '// not committed\n');
  assert.equal(w.ppc('status').status, 1);
});

test('launcher: a rule changed in pp-suite does not reach the project until it is updated', (t) => {
  const w = world(t, { copy: false });
  const old = git(w.current, 'rev-parse', 'HEAD');
  const env = { suite: w.current, home: w.home, probe: probeReal };
  write(join(w.project, PIN_FILE), `${old}\n`);
  makeCopy(w.project, env, { run: runWithoutNpm });
  write(join(w.current, 'tools/ppc/src/cli.mjs'), "console.log('newer');\n");
  const next = committed(w.current);
  assert.match(w.ppc('status').stdout, /^new status/, 'still the version it was pinned to');
  write(join(w.project, PIN_FILE), `${next}\n`);
  makeCopy(w.project, env, { run: runWithoutNpm });
  assert.equal(w.ppc('status').stdout, 'newer\n');
});

// ── ppc init writes the file and makes the copy ──────────────────
function probeReal(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: opts.cwd });
  return r.error ? null : r;
}
/** Runs the git commands for real; `npm ci` only leaves the mark it leaves when it finishes. */
function runWithoutNpm(command, cwd) {
  if (command[0] !== 'npm') return spawnSync(command[0], command.slice(1), { cwd, encoding: 'utf8' });
  write(join(cwd, 'node_modules/.package-lock.json'), '{}');
  return { status: 0 };
}

const HEAD = 'b'.repeat(40);
function machine(t, { dirty = '', head = HEAD, known = true } = {}) {
  const base = scratch(t);
  const project = join(base, 'project');
  mkdirSync(project);
  git(project, 'init', '-q');
  const probe = (cmd, args, opts = {}) => {
    if (cmd !== 'git') return null;
    if (opts.cwd !== SUITE) return probeReal(cmd, args, opts);
    if (args[0] === 'rev-parse') return head ? { status: 0, stdout: `${head}\n` } : { status: 128, stdout: '' };
    if (args[0] === 'status') return { status: 0, stdout: dirty };
    if (args[0] === 'cat-file') return { status: known ? 0 : 1, stdout: '' };
    return { status: 1, stdout: '' };
  };
  return { project, home: join(base, 'home'), env: { suite: SUITE, probe, nodeVersion: '24.21.0', pathDirs: [], home: join(base, 'home') } };
}
const pinSteps = (p) => p.steps.filter((s) => s.id.startsWith('pin-') && !s.done).map((s) => s.id);
const pinCheck = (p) => p.checks.find((c) => c.id === 'ppc-version');

test('init: a new project is pinned to the commit of this pp-suite, and the file is written last, once the copy exists', (t) => {
  const m = machine(t);
  const p = plan(m.project, m.env);
  assert.deepEqual(pinSteps(p), ['pin-clone', 'pin-checkout', 'pin-dependencies', 'pin-file']);
  assert.equal(p.steps.filter((s) => !s.done).at(-1).id, 'pin-file');
  assert.equal(p.steps.at(-1).content, `${HEAD}\n`);
  assert.equal(p.steps.at(-1).target, join(m.project, PIN_FILE));
  assert.deepEqual(p.steps.find((s) => s.id === 'pin-checkout').command, ['git', '-C', copyDir(m.home, HEAD), 'checkout', '--quiet', '--detach', HEAD]);
  assert.equal(pinCheck(p).status, 'missing');
});

test('init: a pinned project keeps its version until --update', (t) => {
  const m = machine(t);
  const old = 'c'.repeat(40);
  write(join(m.project, PIN_FILE), `${old}\n`);
  ready(copyDir(m.home, old));
  const p = plan(m.project, m.env);
  assert.deepEqual(pinSteps(p), []);
  assert.equal(pinCheck(p).status, 'ok');
  assert.match(pinCheck(p).found, /ccccccc.*bbbbbbb.*--update/);
  const updated = plan(m.project, m.env, { update: true });
  assert.deepEqual(pinSteps(updated), ['pin-clone', 'pin-checkout', 'pin-dependencies', 'pin-file']);
  assert.equal(updated.steps.at(-1).content, `${HEAD}\n`);
});

test('init: a pp-suite with uncommitted code cannot be pinned: no commit is that code', (t) => {
  const m = machine(t, { dirty: ' M tools/ppc/src/validate.mjs\n' });
  assert.ok(plan(m.project, m.env).blocked.some((b) => b.id === 'ppc-version' && /uncommitted/.test(b.why)));
  write(join(m.project, PIN_FILE), `${HEAD}\n`);
  ready(copyDir(m.home, HEAD));
  assert.ok(!plan(m.project, m.env).blocked.some((b) => b.id === 'ppc-version'), 'a project already pinned is only read');
  assert.ok(plan(m.project, m.env, { update: true }).blocked.some((b) => b.id === 'ppc-version'));
});

test('init: a pp-suite that is not a git repository leaves the project unpinned and says so', (t) => {
  const m = machine(t, { head: null });
  const p = plan(m.project, m.env);
  assert.deepEqual(pinSteps(p), []);
  assert.equal(pinCheck(p).status, 'info');
  assert.match(renderPlan(p), /not pinned/);
});

test('init: a copy left half made is removed and made again', (t) => {
  const m = machine(t);
  mkdirSync(copyDir(m.home, HEAD), { recursive: true });
  assert.deepEqual(pinSteps(plan(m.project, m.env)), ['pin-clear', 'pin-clone', 'pin-checkout', 'pin-dependencies', 'pin-file']);
});

test('init --copy: makes the copy a project asks for, without touching the project', (t) => {
  const w = world(t, { copy: false });
  const sha = git(w.current, 'rev-parse', 'HEAD');
  write(join(w.project, PIN_FILE), `${sha}\n`);
  const env = { suite: w.current, home: w.home, probe: probeReal };
  assert.match(makeCopy(w.project, env, { run: runWithoutNpm }), /made/);
  assert.equal(git(copyDir(w.home, sha), 'rev-parse', 'HEAD'), sha);
  assert.match(makeCopy(w.project, env, { run: () => assert.fail('nothing to run') }), /already/);
  assert.equal(readFileSync(join(w.project, PIN_FILE), 'utf8'), `${sha}\n`);
});

test('init --copy: says what is missing when there is no version file, or this pp-suite does not have the commit', (t) => {
  const w = world(t, { copy: false });
  const env = { suite: w.current, home: w.home, probe: probeReal };
  assert.throws(() => makeCopy(w.project, env, { run: runWithoutNpm }), (e) => e instanceof InstallError && /git -C .* fetch/.test(e.message));
  rmSync(join(w.project, PIN_FILE));
  assert.throws(() => makeCopy(w.project, env, { run: runWithoutNpm }), (e) => e instanceof InstallError && /not pinned/.test(e.message));
});

test('readPin: the commit, null without a file, and undefined when it is not a commit', (t) => {
  const dir = scratch(t);
  assert.equal(readPin(dir), null);
  write(join(dir, PIN_FILE), 'main\n');
  assert.equal(readPin(dir), undefined);
  write(join(dir, PIN_FILE), `${HEAD}\n`);
  assert.equal(readPin(dir), HEAD);
});
