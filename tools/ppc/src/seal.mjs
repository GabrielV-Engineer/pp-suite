// The seal of the live state (docs/enforcement.md, R2). `ppc` writes the state of the work: .sddpp/active.json, and the status, phase,
// mode and started_at of the slice in progress. The guard refuses a write to it when it recognises one in a command, which a disguised
// command gets past. So after each transition `ppc` writes a digest of that state to .git/sddpp/state.seal, outside the tracked tree;
// `ppc` and the guard (guard.py, `_state_text`, which must build the same text) compare the state with it, so a change made by any other
// hand is seen however it was written. No seal (a project from before it, or a person removed it): the state is trusted.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const SEAL = '.git/sddpp/state.seal';
const LIFECYCLE = /^(status|phase|mode|started_at|red_approved_at):/;

const readOr = (path, fallback) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return fallback;
  }
};

/** The text the seal is a digest of: active.json as written, then the lifecycle lines of the slice it names. */
export function stateText(root) {
  const active = readOr(join(root, '.sddpp/active.json'), '');
  let slice = null;
  try {
    slice = JSON.parse(active)?.slice ?? null;
  } catch {
    slice = null;
  }
  let lines = [];
  if (typeof slice === 'string' && slice) {
    const dir = join(root, '.sddpp/slices');
    const names = existsSync(dir) ? readdirSync(dir).sort() : [];
    const name = names.find((n) => n === `${slice}.md` || n.startsWith(`${slice}-`));
    const front = /^---\n([\s\S]*?)\n---/.exec(name ? readOr(join(dir, name), '') : '');
    lines = front ? front[1].split('\n').filter((l) => LIFECYCLE.test(l)) : [];
  }
  return `${active}\u0000${lines.join('\n')}`;
}

const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
/**
 * With no slice in progress there may be no active.json, or the one `ppc` writes then. A merge or a checkout brings that file or takes it away,
 * so both are the same state (guard.py, NOTHING_IN_PROGRESS).
 */
const NOTHING_IN_PROGRESS = ['\u0000', `${JSON.stringify({ slice: null, phase: null })}\n\u0000`];
/**
 * The folder where git keeps what belongs to this checkout: `.git` itself or, in a git worktree, the folder that its `.git` file names
 * (`gitdir: <path>`, which git may write relative to the checkout). Null outside git. guard.py's `_git_dir` must find the same one.
 */
function gitDir(root) {
  const dot = join(root, '.git');
  try {
    if (statSync(dot).isDirectory()) return dot;
    const named = /^gitdir: (.+)$/m.exec(readFileSync(dot, 'utf8'))?.[1].trim();
    return named ? resolve(root, named) : null;
  } catch {
    return null;
  }
}

/** Where the seal of this checkout is: each worktree has its own, as it has its own active.json. Null outside git. */
export function sealPath(root) {
  const dir = gitDir(root);
  return dir && join(dir, 'sddpp/state.seal');
}

export function writeSeal(root) {
  const path = sealPath(root);
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${sha(stateText(root))}\n`);
}

/** True when a seal exists and the state no longer matches it. */
export function sealBroken(root) {
  const path = sealPath(root);
  const sealed = path && readOr(path, null);
  if (sealed === null) return false;
  const now = stateText(root);
  return !(NOTHING_IN_PROGRESS.includes(now) ? NOTHING_IN_PROGRESS : [now]).map(sha).includes(sealed.trim());
}

/** What to say when the seal is broken; it names the seal of this checkout, which in a worktree is not `.git/sddpp/state.seal`. */
export const sealBrokenMessage = (root) => `the state of the work (.sddpp/active.json, or the status, phase, mode or started_at of the slice in progress) changed outside ppc since its last transition. Nothing was done. Tell the person: if they changed it on purpose, they check it and remove ${existsSync(join(root, SEAL)) ? SEAL : sealPath(root)}, then run the command again`;
