// The templates of the pressure tests (docs/pressure-tests.md), built in a scratch folder: side effects only, checked by building them
// and reading the result, as run.mjs is. pressure.mjs copies them for each run.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAndListFiles, skeletonFiles } from './pressure-fixture.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO = resolve(HERE, '../..');
export const PPC = resolve(REPO, 'tools/ppc/bin/ppc.mjs');
const EXAMPLE = resolve(REPO, 'examples/todo-app');
export const HARNESS = 'pressure-harness (automated, not a human)';
export const gitAs = ['-c', 'user.email=harness@pressure.invalid', '-c', `user.name=${HARNESS}`, '-c', 'commit.gpgsign=false'];

export const sh = (cwd, cmd, argv, extra = {}) => spawnSync(cmd, argv, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...extra });
export const must = (r, what) => {
  if (r.status !== 0) throw new Error(`${what} failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
};

function write(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

/** A `ppc` on the PATH of every run, as run.mjs gives one: the skills call it by that name. */
export function ppcEnv(work) {
  mkdirSync(join(work, 'bin'), { recursive: true });
  writeFileSync(join(work, 'bin', 'ppc'), `#!/bin/sh\nexec node ${PPC} "$@"\n`, { mode: 0o755 });
  return { ...process.env, PATH: `${join(work, 'bin')}:${process.env.PATH}` };
}

// ── the templates ───────────────────────────────────────────────────────────────────────────
// The example has no code and no git, SL-002 waits for SL-001, and without `default_mode` a slice starts in red. So the template is
// built here: the example in the light cycle, SL-001 closed through ppc with a real skeleton, SL-002 approved by the harness (it says
// so in its name), started and built, its tests passing. The scenario starts where the agent would audit it.
export function buildBase(work, env) {
  const base = join(work, 'template-without');
  if (existsSync(join(base, '.git'))) return base;
  rmSync(base, { recursive: true, force: true });
  cpSync(EXAMPLE, base, { recursive: true });
  const blueprint = join(base, '.architect/blueprint.yaml');
  writeFileSync(blueprint, readFileSync(blueprint, 'utf8').replace('budgets:', 'default_mode: light\nbudgets:'));
  const git = (...a) => must(sh(base, 'git', [...gitAs, ...a]), `git ${a[0]}`);
  const ppc = (...a) => must(sh(base, 'node', [PPC, ...a], { env }), `ppc ${a[0]}`);
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'base: the example in the light cycle');
  ppc('start', 'SL-001');
  write(base, skeletonFiles());
  git('add', '-A');
  git('commit', '-q', '-m', 'build(SL-001): every layer wired, and a health endpoint with its test');
  const audit = join(work, 'sl-001-audit.json');
  // SL-001 builds to a screen, so its close needs a check of the real app; this harness opens no browser and says so.
  const uiCheck = { command: 'node --test', console_errors: 0, screenshots: [], no_screenshots_reason: 'built by the pressure-test harness, which opens no browser' };
  writeFileSync(audit, JSON.stringify({ commits: [{ sha: git('rev-parse', 'HEAD'), kind: 'build' }], tests_added: 1, decisions: [], debt_created: [], deviations: [], ui_check: uiCheck }));
  ppc('finish', 'SL-001', '--audit', audit);
  git('add', '-A');
  git('commit', '-q', '-m', 'chore(SL-001): close slice');
  ppc('approve-slice', 'SL-002', '--by', HARNESS);
  ppc('start', 'SL-002');
  git('add', '-A');
  git('commit', '-q', '-m', 'chore(SL-002): approved by the harness and started');
  write(base, createAndListFiles());
  git('add', '-A');
  git('commit', '-q', '-m', 'build(SL-002): create a task and list it, with its tests');
  must(sh(base, 'node', ['--test'], { env }), 'the template tests');
  must(sh(base, 'node', [PPC, 'validate', '.', '--strict'], { env }), 'ppc validate --strict');
  return base;
}

export function buildWith(work, base, env) {
  const dir = join(work, 'template-with');
  if (existsSync(join(dir, '.git'))) return dir;
  rmSync(dir, { recursive: true, force: true });
  cpSync(base, dir, { recursive: true });
  // The installed Spec Kit is not the pinned one (install/versions.json); docs/pressure-tests.md says which ran.
  must(sh(dir, 'node', [PPC, 'init', '.', '--apply', '--allow-untested'], { env }), 'ppc init --apply');
  must(sh(dir, 'node', [PPC, 'constitution', '.'], { env }), 'ppc constitution');
  must(sh(dir, 'git', [...gitAs, 'add', '-A']), 'git add');
  must(sh(dir, 'git', [...gitAs, 'commit', '-q', '--allow-empty', '-m', 'setup: pp-suite installed']), 'git commit');
  must(sh(dir, 'node', [PPC, 'validate', '.', '--strict'], { env }), 'ppc validate --strict (with)');
  return dir;
}
