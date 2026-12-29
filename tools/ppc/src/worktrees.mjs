// The other worktrees of this clone, and the slices each one has open or closed (docs/parallel-plan.md, PAR-02). A slice's start waits
// uncommitted for its close, so a chat in one worktree sees nothing of what another is building. git has the list of worktrees and each
// folder has its own state, so nothing is kept here.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { git } from './gitmeasure.mjs';

/** Each other worktree of the repository: its top folder, the project's folder in it, and whether it is the main one. Empty outside git, or with a single worktree. */
export function otherWorktrees(root) {
  let folders;
  try {
    folders = git(root, ['worktree', 'list', '--porcelain', '-z']).split('\0').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
    if (folders.length < 2) return [];
    const line = (flag) => git(root, ['rev-parse', flag]).replace(/\n$/, '');
    const here = line('--show-toplevel');
    const inside = line('--show-prefix'); // the project may be a folder of its repository
    // git lists the main folder first; it is the one that `git worktree remove` refuses
    return folders.map((f, i) => ({ top: f, folder: join(f, inside), main: i === 0 })).filter((w) => w.top !== here);
  } catch {
    return [];
  }
}

const field = (text, name) => new RegExp(`^${name}:\\s*["']?([\\w-]+)`, 'm').exec(text)?.[1];

/**
 * The slices in progress or done in another worktree: id → { status, folder }, with `removable`, the folder to
 * remove, unless it is the main one. One in progress wins over one done. The two lines are read as
 * text, so a file that a merge left with conflict marks still counts; a folder that is gone has no slices.
 */
export function slicesElsewhere(root) {
  const found = new Map();
  for (const { top, folder, main } of otherWorktrees(root)) {
    const dir = join(folder, '.sddpp/slices');
    let names = [];
    try {
      names = readdirSync(dir).filter((n) => n.endsWith('.md'));
    } catch {
      // the folder was deleted without telling git, or has no plan
    }
    for (const name of names) {
      let text;
      try {
        text = readFileSync(join(dir, name), 'utf8');
      } catch {
        continue;
      }
      const id = field(text, 'id');
      const status = field(text, 'status');
      if (id && (status === 'in_progress' || (status === 'done' && !found.has(id)))) found.set(id, { status, folder, ...(main ? {} : { removable: top }) });
    }
  }
  return found;
}
