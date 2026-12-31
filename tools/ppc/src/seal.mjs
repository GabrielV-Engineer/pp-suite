// The seal of the live state (docs/enforcement.md, R2). `ppc` writes the state of the work: .sddpp/active.json, and the status, phase,
// mode and started_at of the slice in progress. The guard refuses a write to it when it recognises one in a command, which a disguised
// command gets past. So after each transition `ppc` writes a digest of that state to .git/sddpp/state.seal, outside the tracked tree;
// `ppc` and the guard (guard.py, `_state_text`, which must build the same text) compare the state with it, so a change made by any other
// hand is seen however it was written. No seal (a project from before it, or a person removed it): the state is trusted.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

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
 * Where the seal of this checkout is, null outside git. git keeps what belongs to a checkout in `.git` at its top or, in a git worktree, in
 * the folder that its `.git` file names (`gitdir: <path>`, which may be relative to the checkout): each worktree has its own seal, as it has
 * its own active.json. A project that is a folder of its repository has its own too, under the name of that folder. guard.py's
 * `_seal_path` must find the same one.
 */
export function sealPath(root) {
  try {
    const project = realpathSync(root);
    for (let top = project; ; top = dirname(top)) {
      const dot = join(top, '.git');
      if (existsSync(dot)) {
        const named = statSync(dot).isDirectory() ? dot : /^gitdir: (.+)$/m.exec(readFileSync(dot, 'utf8'))?.[1].trim();
        return named ? join(resolve(top, named), 'sddpp', relative(top, project), 'state.seal') : null;
      }
      if (top === dirname(top)) return null;
    }
  } catch {
    return null;
  }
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

/** What to say when the seal is broken; it names the seal of this checkout, which in a worktree, or a folder of a repository, is not `.git/sddpp/state.seal`. */
export const sealBrokenMessage = (root) => `the state of the work (.sddpp/active.json, or the status, phase, mode or started_at of the slice in progress) changed outside ppc since its last transition. Nothing was done. Tell the person: if they changed it on purpose, they check it and remove ${existsSync(join(root, SEAL)) ? SEAL : sealPath(root)}, then run the command again`;
