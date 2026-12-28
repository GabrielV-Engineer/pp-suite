// Which commit of pp-suite a project runs: `.sddpp/ppc-version` holds it, and `~/.local/share/pp-suite/<commit>` is this machine's copy.
// Without it, whatever was checked out in pp-suite ran in every project, so a change in a rule or in how lines are counted reached
// audits that were already closed (issue #6). No dependency is imported here: bin/ppc.mjs reads this before any is known to be installed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

export const PIN_FILE = '.sddpp/ppc-version';
/** What `npm ci` writes when it finishes: a copy without it was left half made. */
export const READY_MARK = 'tools/ppc/node_modules/.package-lock.json';
/** The parts of pp-suite whose uncommitted changes would make the commit a wrong name for the code. */
const CODE = ['tools/ppc', 'contract', 'sdd-pp', 'architect-pp', 'install'];

export const copyDir = (home, commit) => join(home, '.local/share/pp-suite', commit);
export const copyReady = (home, commit) => existsSync(join(copyDir(home, commit), READY_MARK));

/** The commit a project is pinned to; null when it is not pinned, undefined when the file holds something else. */
export function readPin(root) {
  let text;
  try {
    text = readFileSync(join(root, PIN_FILE), 'utf8');
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    return undefined;
  }
  return /^([0-9a-f]{40})\r?\n?$/.exec(text)?.[1];
}

/** Whether pp-suite's code differs from its commit, new files included. `probe` runs a command and returns its result. */
export function codeChanged(suite, probe) {
  const r = probe('git', ['status', '--porcelain', '--', ...CODE], { cwd: suite });
  return r?.status !== 0 || r.stdout.trim() !== '';
}

const isProject = (dir) => existsSync(join(dir, '.sddpp')) || existsSync(join(dir, '.architect'));
const isDirectory = (path) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** The project a command line is about: the first argument that is a project's folder, else the folder it is run from. */
export function projectOf(args, cwd) {
  const named = args.filter((a) => a && !a.startsWith('-')).map((a) => resolve(cwd, a)).find((path) => isDirectory(path) && isProject(path));
  return named ?? cwd;
}

/**
 * Which pp-suite runs a command: `{ suite }`, or `{ problem }` when the project asks for a commit this machine has no copy of. Another
 * version is never run in its place. `init` and help are always the current pp-suite's: that is how a project moves to a newer one.
 */
export function chooseSuite(argv, { suite, cwd, home }) {
  const [command, ...rest] = argv;
  if (!command || ['init', 'help', '--help', '-h'].includes(command)) return { suite };
  const root = projectOf(rest, cwd);
  const pin = readPin(root);
  if (pin === null) return { suite };
  const where = root === cwd ? '' : ` ${JSON.stringify(root)}`;
  if (pin === undefined) return { problem: `${join(root, PIN_FILE)} must hold one full commit of pp-suite and nothing else. Restore it from git, or write it again with: ppc init${where} --apply --update` };
  if (basename(suite) === pin) return { suite };
  if (copyReady(home, pin)) return { suite: copyDir(home, pin) };
  // A checkout of exactly that commit, as the CI workflow makes, needs no copy.
  const probe = (cmd, args, opts) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (probe('git', ['rev-parse', 'HEAD'], { cwd: suite }).stdout?.trim() === pin && !codeChanged(suite, probe)) return { suite };
  return { problem: `this project uses ppc at pp-suite commit ${pin.slice(0, 7)} (${PIN_FILE}), and this machine has no copy of it. Make it with: ppc init${where} --copy` };
}
