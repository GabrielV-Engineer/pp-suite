// The project's own commands, run by `ppc` (docs/contract-v0.1.md, "The tests at the close"). A close that rests on a count the agent wrote
// says only what the agent says, so `ppc finish` runs the command a person recorded and goes by how it ends.

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from './gitmeasure.mjs';

export const SUITE_MINUTES = 60;
export const EXCEPTION = 'suite_override_reason';

/** What a command of the project is told about the folder it runs in; its number is empty outside a folder `ppc parallel start` made. */
export const placeEnv = ({ number, slice, main }) => ({ PP_FOLDER_NUMBER: String(number ?? ''), PP_SLICE: slice, PP_MAIN_FOLDER: main });

/**
 * Run one command of the project in a folder: null when it ends well, or { how, log }. What it prints may hold a secret, so it goes to a
 * file in git's own folder and never to the screen or a record.
 */
export function runLogged(folder, name, command, { minutes, env = {} }) {
  const r = spawnSync('sh', ['-c', command], {
    cwd: folder, encoding: 'utf8', timeout: minutes * 60 * 1000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
  if (r.status === 0) return null;
  const log = join(git(folder, ['rev-parse', '--absolute-git-dir']).trim(), 'sddpp', `${name}.log`);
  mkdirSync(dirname(log), { recursive: true });
  writeFileSync(log, `$ ${command}\n${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `${r.error.message}\n` : ''}`, { mode: 0o600 });
  return { how: r.status === null ? 'it did not finish' : `exit ${r.status}`, log };
}

/** The whole suite, now: { suite, failure }. `suite` is what the audit keeps. */
export function runSuite(folder, command, env) {
  const from = Date.now();
  const failure = runLogged(folder, 'test', command, { minutes: SUITE_MINUTES, env });
  return { suite: { command, passed: !failure, seconds: Math.round((Date.now() - from) / 1000) }, failure };
}
