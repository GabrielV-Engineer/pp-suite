// Reading git and measuring one commit. No package is imported here: the experiment's measuring library (tools/eval) loads this module,
// through mutation.mjs, in a checkout where nothing was installed.

import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
import { isDocumentation, isGeneratedPath, isTestPath } from './testpaths.mjs';

const SHA = /^[0-9a-f]{7,40}$/;
/** Contract bookkeeping is neither code nor tests: it is never measured and never trips C02/C03. */
const BOOKKEEPING = /^(\.sddpp|\.architect)\//;
export const isBookkeeping = (path) => BOOKKEEPING.test(path);

export function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

/**
 * git names the files of a commit, a diff or `status` from the top of the repository, and the project may be a folder of it: this gives
 * the names the project uses. A file outside the project is `../other/x.ts`: a slice that changes one is still seen.
 */
export function projectPaths(root, paths) {
  const prefix = git(root, ['rev-parse', '--show-prefix']).replace(/\n$/, '');
  return prefix ? paths.map((p) => posix.relative(prefix, p)) : paths;
}
export const isOutside = (path) => path.startsWith('../');

/** Full commit id, or null when the commit does not exist (or this is not a repository). */
export function resolve(root, sha) {
  if (!SHA.test(sha)) return null; // never hand anything but hex to git
  try {
    return git(root, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]).trim() || null;
  } catch {
    return null;
  }
}

/** The slice's commits, oldest first: its audit's once it is closed, otherwise those whose subject is `type(<id>)`. */
export function sliceCommits(root, slice) {
  if (slice.audit?.commits?.length) return slice.audit.commits.map((c) => String(c.sha));
  const own = new RegExp(`^\\w+\\(${slice.id}\\)`);
  return git(root, ['log', '--reverse', '--format=%H %s']).split('\n').filter((l) => own.test(l.slice(l.indexOf(' ') + 1))).map((l) => l.slice(0, l.indexOf(' ')));
}

/** Hand-written files a commit changed, with changed-line counts. Renames count as delete plus add; binaries as 0. */
export function changes(root, full, generated = []) {
  const raw = git(root, ['diff-tree', '--no-commit-id', '--numstat', '-r', '--root', '--no-renames', '-z', full]);
  const records = raw.split('\0').filter(Boolean).map((record) => record.split('\t'));
  const paths = projectPaths(root, records.map(([, , ...path]) => path.join('\t')));
  const count = (n) => (n === '-' ? 0 : Number(n));
  return records
    .map(([added, deleted], i) => ({ path: paths[i], lines: count(added) + count(deleted) }))
    .filter((f) => !isBookkeeping(f.path) && !isGeneratedPath(f.path, generated));
}

/** Every path a commit changed, bookkeeping and generated files included. */
export function allPaths(root, full) {
  return projectPaths(root, git(root, ['diff-tree', '--no-commit-id', '--name-only', '-r', '--root', '--no-renames', '-z', full]).split('\0').filter(Boolean));
}

/**
 * What one commit changed, or null if it does not exist. `generated`, `tests` and `claimed` (the components' files) are the globs the
 * blueprint declares. Documentation no component claims has its own count.
 */
export function measure(root, sha, generated = [], tests = [], claimed = []) {
  const full = resolve(root, sha);
  if (!full) return null;
  const files = changes(root, full, generated);
  const lines = (list) => list.reduce((sum, f) => sum + f.lines, 0);
  const rest = files.filter((f) => !isTestPath(f.path, tests));
  const documentation_lines = lines(rest.filter((f) => isDocumentation(f.path, claimed)));
  return { full, files, production_lines: lines(rest) - documentation_lines, test_lines: lines(files) - lines(rest), documentation_lines };
}
