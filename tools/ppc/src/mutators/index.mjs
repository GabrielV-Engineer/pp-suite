// The tools that put small faults in the code, one per file of this folder, and one result for all of them. Each one says:
//   id, name, version (the one tried), licence, home, languages, extensions
//   place   the folder of the project where a file is measured, '' for the project itself: (root, file) => string
//   ready   null, or what is missing: (dir) => string | null
//   run     what the tool found, in the common format (mutation-testing-elements): (dir, files, out) => report. `out` is an empty folder for it;
//           it throws when the tool did not finish, or when the tests already failed
//   setup   how to install and set it up in a project: (dir, facts) => { install, add, write, ignore, notes }
//   isTest  optional: whether a file is one of its tests, for what the names pp-suite knows do not cover: (root, file) => boolean
//   ci      optional: the commands that put it in a clean machine, when it is not a dependency of the project: () => string[]
// tools/ppc/test/mutators.test.mjs holds what every one of them owes.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { MUTATION_MINUTES, readJson } from './common.mjs';
import { keeping, ownFolder } from './keep.mjs';
import cargoMutants from './cargomutants.mjs';
import cosmicRay from './cosmicray.mjs';
import gremlins from './gremlins.mjs';
import infection from './infection.mjs';
import mull from './mull.mjs';
import mutant from './mutant.mjs';
import muter from './muter.mjs';
import pit from './pit.mjs';
import stryker from './stryker.mjs';
import strykernet from './strykernet.mjs';

export const MUTATORS = [stryker, strykernet, gremlins, pit, mull, cosmicRay, cargoMutants, infection, muter, mutant];

const STATUSES = new Set(['Killed', 'Survived', 'NoCoverage', 'CompileError', 'RuntimeError', 'Timeout', 'Ignored', 'Pending']);

/** The tool that measures a file, or undefined. */
export const mutatorOf = (file, mutators = MUTATORS) => mutators.find((m) => m.extensions.includes(extname(file).toLowerCase()));

/** Whether the tool of a file knows it as a test. */
export const testForTool = (root, file) => Boolean(mutatorOf(file)?.isTest?.(root, file));

/** The files by tool and by the folder where it runs: [{ tool, place, files }], and those no tool takes in `none`. */
export function groupFiles(root, files, mutators = MUTATORS) {
  const groups = new Map();
  const none = [];
  for (const file of files) {
    const tool = mutatorOf(file, mutators);
    if (!tool) {
      none.push(file);
      continue;
    }
    const place = tool.place(root, file);
    const key = `${tool.id}\0${place}`;
    if (!groups.has(key)) groups.set(key, { tool, place, files: [] });
    groups.get(key).files.push(file);
  }
  return { groups: [...groups.values()], none };
}

/** The command a person registered (docs/mutation-testing.md, "A command of your own"), as one more tool that takes every file. */
const registered = (command) => ({
  id: 'command',
  name: 'the command of the project',
  languages: [],
  ready: () => null,
  run(dir, files, out) {
    const report = join(out, 'report.json');
    const r = spawnSync('sh', ['-c', command], { cwd: dir, encoding: 'utf8', timeout: MUTATION_MINUTES * 60 * 1000, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PP_MUTATION_FILES: files.join('\n'), PP_MUTATION_REPORT: report } });
    const data = readJson(report);
    if (data) return data; // many of these tools end badly because a fault was not noticed, which is what the report says
    // what it prints may hold a secret, so it goes to a file and not to the screen
    const log = join(ownFolder(dir), 'mutation.log');
    writeFileSync(log, `$ ${command}\n${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `${r.error.message}\n` : ''}`, { mode: 0o600 });
    throw new Error(`it left no report in the common format where PP_MUTATION_REPORT says (${r.status === null ? 'it did not finish' : `exit ${r.status}`}); log: ${log}`);
  },
});

/** One report checked and put in the project's names: { files: { [file]: { mutants } }, others }. It throws when it is not the common format. */
function checked(root, dir, asked, data) {
  if (!data || typeof data.files !== 'object' || data.files === null) throw new Error('its report is not in the common format (mutation-testing-elements)');
  const files = {};
  const others = [];
  for (const [key, value] of Object.entries(data.files)) {
    const named = key.startsWith('file:') ? fileURLToPath(key) : key;
    const path = relative(resolve(root), isAbsolute(named) ? named : resolve(dir, named)).replaceAll('\\', '/');
    if (!Array.isArray(value?.mutants)) throw new Error(`its report has no list of changes for ${key}`);
    for (const m of value.mutants) {
      if (!STATUSES.has(m?.status)) throw new Error(`its report says "${m?.status}" of a change, which is not in the common format`);
      if (['Survived', 'NoCoverage'].includes(m.status) && !(m.location?.start?.line >= 1)) throw new Error(`its report does not say where a change it missed is (${key})`);
    }
    if (asked.includes(path)) files[path] = { ...value, mutants: [...(files[path]?.mutants ?? []), ...value.mutants] };
    else if (value.mutants.length) others.push(path);
  }
  if (others.length && !Object.keys(files).length) throw new Error(`its report speaks only of other files (${others.slice(0, 3).join(', ')})`);
  return files;
}

/**
 * Measure `files` with the tool of each one, or with the registered `command`: { report, unknown, untouched, restored }.
 *   unknown    what could not be measured and why: [{ tool, languages, files, missing, why }]. `missing` is a tool that is not there
 *   untouched  files a tool did look at and tried no change in
 *   restored   files a tool left changed, put back
 */
export function measureFiles(root, files, { command, mutators = MUTATORS } = {}) {
  const report = { files: {} };
  const unknown = [];
  const untouched = [];
  const { groups, none } = command ? { groups: files.length ? [{ tool: registered(command), place: '', files }] : [], none: [] } : groupFiles(root, files, mutators);
  if (none.length) unknown.push({ tool: null, languages: [...new Set(none.map((f) => extname(f)))], files: none, missing: true, why: 'ppc knows no mutation tool for them' });
  const [, restored] = keeping(root, files, () => {
    for (const { tool, place, files: own } of groups) {
      const dir = join(root, place);
      const left = (missing, why) => unknown.push({ tool: tool.id, languages: tool.languages, files: own, missing, why });
      const lacks = tool.ready(dir);
      if (lacks) {
        left(true, lacks);
        continue;
      }
      mkdirSync(ownFolder(root), { recursive: true });
      const out = mkdtempSync(join(ownFolder(root), 'mutation-run-'));
      try {
        const read = checked(root, dir, own, tool.run(dir, own.map((f) => (place ? f.slice(place.length + 1) : f)), out));
        Object.assign(report.files, read);
        untouched.push(...own.filter((f) => !read[f]?.mutants.length));
      } catch (error) {
        left(false, `${tool.name}: ${error.message}`);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    }
  });
  return { report, unknown, untouched, restored };
}
