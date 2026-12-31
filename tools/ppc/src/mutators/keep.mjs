// The files a mutation tool works on stay as they were (docs/mutation-testing.md, "Your files"). Some tools write each fault into the file
// itself and take it out after the tests, so one that is cut half way leaves a fault in the code. What the files held is written in git's own
// folder before the tool starts, and compared when it ends. If `ppc` itself is killed, that copy is still there, and nothing else is measured
// until it is put back.

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { git } from '../gitmeasure.mjs';

/** Git's own folder for this checkout, where `ppc` keeps what is of no record; the system's for temporary files outside git. */
export function ownFolder(root) {
  try {
    return join(git(root, ['rev-parse', '--absolute-git-dir']).trim(), 'sddpp');
  } catch {
    return join(tmpdir(), 'ppc-mutation');
  }
}
const place = (root) => join(ownFolder(root), 'mutating');
const found = (root) => join(ownFolder(root), 'mutated-files');
const same = (a, b) => existsSync(a) && readFileSync(a).equals(readFileSync(b));

/** Put back every file that differs from its copy, and drop the copy: { files, found }, or null when there is no copy. `found` keeps what they held. */
export function putBack(root) {
  const copy = place(root);
  if (!existsSync(join(copy, 'files.json'))) return null;
  const files = [];
  for (const { path, mode } of JSON.parse(readFileSync(join(copy, 'files.json'), 'utf8')).files) {
    const target = join(root, path);
    const kept = join(copy, 'files', path);
    if (same(target, kept)) continue;
    if (!files.length) rmSync(found(root), { recursive: true, force: true });
    if (existsSync(target)) {
      mkdirSync(dirname(join(found(root), path)), { recursive: true });
      writeFileSync(join(found(root), path), readFileSync(target));
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(kept));
    chmodSync(target, mode);
    files.push(path);
  }
  rmSync(copy, { recursive: true, force: true });
  return { files, found: found(root) };
}

const running = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/** Why nothing can be measured now, or null: another run is at work here, or one was cut and its files were not put back. */
export function heldBy(root) {
  const file = join(place(root), 'files.json');
  if (!existsSync(file)) return null;
  const { pid, files } = JSON.parse(readFileSync(file, 'utf8'));
  if (pid !== process.pid && running(pid)) return `another mutation run is at work in this folder (process ${pid}): wait for it to end`;
  const changed = files.filter((f) => !same(join(root, f.path), join(place(root), 'files', f.path))).map((f) => f.path);
  if (!changed.length) return rmSync(place(root), { recursive: true, force: true }) ?? null;
  return `a mutation run was cut, and it may have left a fault in ${changed.join(', ')}. To put ${changed.length === 1 ? 'it' : 'them'} back as before that run: ppc mutation --restore`;
}

/** Run `work` with a copy of `files` kept, and put back what it leaves changed: [what it returned, what was put back or null]. */
export function keeping(root, files, work, { finish = putBack } = {}) {
  const held = heldBy(root);
  if (held) throw new Error(held);
  const copy = place(root);
  const making = `${copy}-${process.pid}`;
  rmSync(making, { recursive: true, force: true });
  mkdirSync(join(making, 'files'), { recursive: true, mode: 0o700 });
  const list = files.filter((f) => existsSync(join(root, f))).map((path) => {
    mkdirSync(dirname(join(making, 'files', path)), { recursive: true });
    writeFileSync(join(making, 'files', path), readFileSync(join(root, path)));
    return { path, mode: statSync(join(root, path)).mode & 0o777 };
  });
  writeFileSync(join(making, 'files.json'), JSON.stringify({ pid: process.pid, files: list }));
  rmSync(copy, { recursive: true, force: true });
  renameSync(making, copy); // whole or not at all
  // with somebody listening, Ctrl+C ends the tool and not ppc, which then puts the files back
  const stay = () => {};
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const s of signals) process.on(s, stay);
  let result;
  let back = null;
  try {
    result = work();
  } finally {
    back = finish(root);
    for (const s of signals) process.off(s, stay);
  }
  return [result, back?.files?.length ? back : null];
}
