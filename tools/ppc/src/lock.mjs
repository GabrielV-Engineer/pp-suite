// One program at a time, for each name, in every folder of a repository: the join of a slice, the run of the automatic pace, and a slice that
// starts under a list (docs/autonomy-plan.md). A file in git's own folder says which process has it.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bornAt, isAlive } from './chats.mjs';
import { git } from './gitmeasure.mjs';
import { LifecycleError } from './lifecycle.mjs';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const textIn = (path) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null; // it was released meanwhile
  }
};

/** A lock whose process is gone was left by a kill, and is taken over. `busy` says who has it. `wait`: how long to wait for it, in ms. */
export function lock(root, name, busy, { wait = 0 } = {}) {
  const dir = join(git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), 'sddpp');
  const path = join(dir, `${name}.lock`);
  mkdirSync(dir, { recursive: true });
  for (const end = Date.now() + wait; ;) {
    try {
      writeFileSync(path, `${process.pid} ${bornAt(process.pid)}`, { flag: 'wx' });
      return () => rmSync(path, { force: true });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const held = textIn(path);
    if (held === null) continue;
    const [number, ...born] = held.split(' ');
    const pid = Number(number);
    // no number in it: another one is writing it now
    if (pid > 0 && !isAlive({ pid, born: born.join(' ') })) {
      if (textIn(path) === held) rmSync(path, { force: true });
      continue;
    }
    if (Date.now() >= end) throw new LifecycleError(`${busy(pid || 'unknown')}. If none is, remove ${path}`);
    sleep(50);
  }
}
