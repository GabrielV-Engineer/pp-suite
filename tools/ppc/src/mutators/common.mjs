// What the mutation tools share. No package is imported in this folder: the experiment's measuring library (tools/eval) loads it in a checkout
// where nothing was installed.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join, posix } from 'node:path';

/** How long one tool may work before it is stopped: as long as the whole suite at a close. */
export const MUTATION_MINUTES = 60;

/** Run one tool, with its arguments as a list and no shell, so the name of a file is never read as a command: { status, text, cut }. */
export function run(cwd, program, args, { env = {}, minutes = MUTATION_MINUTES } = {}) {
  const r = spawnSync(program, args, { cwd, encoding: 'utf8', timeout: minutes * 60 * 1000, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', ...env } });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  if (r.error && !timedOut) throw new Error(`could not start ${program}: ${r.error.message}`);
  if (timedOut || r.signal) throw new Error(timedOut ? `it was stopped after ${minutes} minutes` : `it was cut (${r.signal})`);
  return { status: r.status, text: `${r.stdout ?? ''}${r.stderr ?? ''}`, stdout: r.stdout ?? '' };
}

/** The end of what a tool printed, without the colours. */
// eslint-disable-next-line no-control-regex
export const tail = (text, max = 1500) => String(text ?? '').replace(/\x1b\[[0-9;]*m/g, '').trim().slice(-max);

/** Where a program is in the PATH, or null. */
export function onPath(program) {
  for (const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) if (existsSync(join(dir, program))) return join(dir, program);
  return null;
}

/** The folders from the one that holds a file up to the project, nearest first: ['packages/a/src', 'packages/a', 'packages', '']. */
export function foldersUp(file) {
  const out = [];
  for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir)) out.push(dir);
  return [...out, ''];
}

/** A file of one of the folders above `dir` (itself included), up to the top of the disk: what node_modules and the like are looked for with. */
export function findUp(dir, name) {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, name))) return join(at, name);
    if (at === dirname(at)) return null;
  }
}

/** Whether Bazel builds this folder: the tools do not know it, so it goes as the command that runs the tests. */
export const onBazel = (dir) => ['MODULE.bazel', 'WORKSPACE', 'WORKSPACE.bazel'].some((f) => findUp(dir, f));

export const read = (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};
export const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
