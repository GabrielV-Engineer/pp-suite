// The other worktrees of this clone, and the slices each one has open or closed (docs/parallel-plan.md, PAR-02). A slice's start waits
// uncommitted for its close, so a chat in one worktree sees nothing of what another is building. git has the list of worktrees and each
// folder has its own state, so nothing is kept here.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from './gitmeasure.mjs';

/** Each other worktree of the repository: its top folder, the project's folder in it, and whether it is the main one. Empty outside git, or with a single worktree. */
export function otherWorktrees(root) {
  let folders;
  try {
    folders = git(root, ['worktree', 'list', '--porcelain', '-z']).split('\0').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
    if (folders.length < 2) return [];
    const line = (flag) => git(root, ['rev-parse', flag]).replace(/\n$/, '');
    const here = line('--show-toplevel');
    const inside = line('--show-prefix').replace(/\/$/, ''); // the project may be a folder of its repository; a chat is found by the exact path of its folder
    // git lists the main folder first; it is the one that `git worktree remove` refuses
    return folders.map((f, i) => ({ top: f, folder: join(f, inside), main: i === 0 })).filter((w) => w.top !== here);
  } catch {
    return [];
  }
}

// What `ppc parallel start` notes about a folder it made (PAR-10): its slice, its number and whether it is ready. In git's own folder for that
// worktree, like the seal, so it is never committed and goes when the folder goes.
const recordPath = (folder) => join(git(folder, ['rev-parse', '--absolute-git-dir']).trim(), 'sddpp/folder.json');

/** { slice, number, ready } of a folder `ppc parallel start` made; null for any other. */
export function folderRecord(folder) {
  try {
    return JSON.parse(readFileSync(recordPath(folder), 'utf8'));
  } catch {
    return null;
  }
}

export function writeFolderRecord(folder, record) {
  const path = recordPath(folder);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record)}\n`);
}

/** The branch every slice starts from and is joined to, or null when git does not say which it is. */
export function mainBranch(root) {
  const ask = (...args) => {
    try {
      return git(root, args).trim();
    } catch {
      return '';
    }
  };
  const remote = ask('symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '');
  return [remote, 'main', 'master'].find((b) => b && ask('rev-parse', '--verify', '--quiet', `refs/heads/${b}`)) ?? null;
}

/** Whether commit `a` is in the history of `b`. */
export function isAncestor(root, a, b) {
  try {
    git(root, ['merge-base', '--is-ancestor', a, b]);
    return true;
  } catch {
    return false;
  }
}

const field = (text, name) => new RegExp(`^${name}:\\s*["']?([\\w-]+)`, 'm').exec(text)?.[1];

/**
 * The slices in progress or done in another worktree, and those `ppc parallel start` made a folder for (`prepared`, until they start):
 * id → { status, folder }, with `removable`, the folder to remove, unless it is the main one. One in progress wins over the others. The two lines are read as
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
    const made = main ? null : folderRecord(folder)?.slice;
    for (const name of names) {
      let text;
      try {
        text = readFileSync(join(dir, name), 'utf8');
      } catch {
        continue;
      }
      const id = field(text, 'id');
      let status = field(text, 'status');
      if (id && id === made && ['planned', 'ready'].includes(status)) status = 'prepared';
      if (id && (status === 'in_progress' || (['done', 'prepared'].includes(status) && !found.has(id)))) found.set(id, { status, folder, ...(main ? {} : { removable: top }) });
    }
  }
  return found;
}

/**
 * The unfinished slices planned against an older design: `here`, to be reread in this folder, and `elsewhere`, open or closed in another
 * worktree. Rereading those here would change a file that worktree is changing too, and the merge would conflict (PAR-12).
 */
export function behindDesign(model) {
  const behind = model.slices.filter((s) => !['done', 'dropped'].includes(s.data.status) && s.data.blueprint_revision < model.blueprint.data.revision);
  const others = behind.length ? slicesElsewhere(model.root) : new Map();
  return {
    here: behind.filter((s) => !others.has(s.data.id)),
    elsewhere: behind.filter((s) => others.has(s.data.id)).map((s) => ({ slice: s.data.id, status: others.get(s.data.id).status, folder: others.get(s.data.id).folder })),
  };
}

/** What a slice's state in another worktree is called. */
export const stateWords = (status) => ({ done: 'closed', prepared: 'waiting to start' })[status] ?? 'in progress';
/** "SL-001 is in progress in <folder>", for each of them. */
export const whereabouts = (elsewhere) => elsewhere.map((e) => `${e.slice} is ${stateWords(e.status)} in ${e.folder}`).join('; ');

const BLUEPRINT = '.architect/blueprint.yaml';
const REQUESTS = '.sddpp/change-requests';
const committed = (folder, path) => {
  try {
    return git(folder, ['show', `HEAD:./${path}`]);
  } catch {
    return '';
  }
};

/** Whether a request was marked applied in that folder and waits for its commit. */
function appliedUncommitted(folder) {
  try {
    return readdirSync(join(folder, REQUESTS)).some((n) => n.endsWith('.md') && field(readFileSync(join(folder, REQUESTS, n), 'utf8'), 'status') === 'applied'
      && field(committed(folder, `${REQUESTS}/${n}`), 'status') !== 'applied');
  } catch {
    return false;
  }
}

/**
 * The newest design another worktree holds at this project's revision or a later one, when it is not this very design: { folder, revision }.
 * Two designs with the same number merge without a conflict and without raising it (docs/parallel-plan.md, PAR-06). A design still being
 * written there does not count until its request is applied or it is committed: otherwise two chats would each wait for the other.
 */
export function designElsewhere(root) {
  let found;
  for (const { folder } of otherWorktrees(root)) {
    try {
      const mine = readFileSync(join(root, BLUEPRINT), 'utf8');
      const theirs = appliedUncommitted(folder) ? readFileSync(join(folder, BLUEPRINT), 'utf8') : committed(folder, BLUEPRINT);
      const revision = Number(field(theirs, 'revision'));
      if (theirs !== mine && revision >= Number(field(mine, 'revision')) && !(found?.revision >= revision)) found = { folder, revision };
    } catch {
      // the folder was deleted without telling git, or has no design
    }
  }
  return found;
}

/** The highest change request number in the other worktrees, or 0. The file name carries the id (T12). */
export function lastRequestElsewhere(root) {
  const numbers = otherWorktrees(root).flatMap(({ folder }) => {
    try {
      return readdirSync(join(folder, REQUESTS)).map((n) => Number(/^CR-(\d+)/.exec(n)?.[1] ?? 0));
    } catch {
      return []; // the folder was deleted without telling git, or has no requests
    }
  });
  return Math.max(0, ...numbers);
}

/** The highest debt number of a component's code in the other worktrees, or 0. Read as text, so a register with conflict marks still counts. */
export function lastDebtElsewhere(root, code) {
  const numbers = otherWorktrees(root).flatMap(({ folder }) => {
    try {
      return [...readFileSync(join(folder, '.sddpp/debt.yaml'), 'utf8').matchAll(new RegExp(`^[\\s-]*id:\\s*["']?DEBT-${code}-(\\d+)`, 'gm'))].map((m) => Number(m[1]));
    } catch {
      return []; // the same, or no debt
    }
  });
  return Math.max(0, ...numbers);
}
