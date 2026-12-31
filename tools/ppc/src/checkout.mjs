import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

/**
 * The top of the repository (or of the git worktree) a project is in, and the project's folder inside it: '' when it is the top itself.
 * Null outside git. Read from the files, since the hooks and `ppc init` ask before anything else is known to work.
 */
export function checkoutOf(root) {
  try {
    const project = realpathSync(root);
    for (let top = project; ; top = dirname(top)) {
      if (existsSync(join(top, '.git'))) return top === project ? { top: root, inside: '' } : { top, inside: relative(top, project) };
      if (top === dirname(top)) return null;
    }
  } catch {
    return null;
  }
}
