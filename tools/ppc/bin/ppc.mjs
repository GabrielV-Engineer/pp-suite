#!/usr/bin/env node
// Starts the ppc a project is pinned to (src/pin.mjs). It imports no dependency.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chooseSuite } from '../src/pin.mjs';

const argv = process.argv.slice(2);
const { suite, problem } = chooseSuite(argv, { suite: fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, ''), cwd: process.cwd(), home: homedir() });
if (problem && argv[0] === 'session') {
  // The session hook shows only what a successful command prints: say it there, rather than start a session with no state and no reason.
  console.log(`pp-suite: ${problem}`);
} else if (problem) {
  console.error(`ppc: ${problem}\nNothing was done.`);
  process.exitCode = 1;
} else {
  await import(pathToFileURL(join(suite, 'tools/ppc/src/cli.mjs')).href);
}
