// Getting a project ready to be measured (docs/mutation-testing.md): what to install and write, for its own languages, and a small real run that
// proves it works. `ppc` installs nothing: Claude Code does, once a person said yes to `ppc ask mutation`.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { git } from './gitmeasure.mjs';
import { howLong, runMutation } from './mutation.mjs';
import { groupFiles, testForTool } from './mutators/index.mjs';
import { ownFolder } from './mutators/keep.mjs';
import { isDocumentation, isGeneratedPath, isTestPath } from './testpaths.mjs';

const CONFIGURES = /(^|\/)[^/]*\.(config|conf|setup)\.\w+$|(^|\/)\.[^/]+$|\.d\.[cm]?ts$|(^|\/)(scripts?|migrations?)\//i;

/** The code git has that a tool could measure, without tests, generated files or configuration. */
export function measurable(root, { generated = [], tests = [] } = {}) {
  let files;
  try {
    files = git(root, ['ls-files', '-z']).split('\0').filter(Boolean);
  } catch {
    return [];
  }
  return files.filter((f) => !isTestPath(f, tests) && !isGeneratedPath(f, generated) && !isDocumentation(f, []) && !CONFIGURES.test(f) && !/^(\.sddpp|\.architect|\.claude|\.specify)\//.test(f) && existsSync(join(root, f)) && !testForTool(root, f));
}

/** The tools this project calls for, where each one runs, and what is missing: [{ tool, place, files, lacks }]. */
export const toolsNeeded = (root, globs) => groupFiles(root, measurable(root, globs)).groups.map((g) => ({ ...g, lacks: g.tool.ready(join(root, g.place)) }));

/** What Claude Code does to set the tools up, in the order it does it. */
export function renderSetup(root, needed, { command } = {}) {
  if (command) return `The project has a mutation command of its own: ${command}\nNothing to install from here. To see that it works:  ppc mutation --check\n`;
  if (!needed.length) return 'There is no committed code in a language ppc knows a mutation tool for. Commit the code first, or register a command: ppc ask mutation --command "<command>"\n';
  const out = ['For Claude Code to carry out, in one chore commit of its own. ppc installs nothing.', ''];
  for (const { tool, place, files, lacks } of needed) {
    out.push(`${tool.name} ${tool.version} for ${tool.languages.join(' and ')}${place ? ` in ${place}/` : ''} (${tool.licence}; ${tool.home})${lacks ? '' : ' — it is there already'}`);
    if (tool.paid) out.push(`  LICENCE: ${tool.paid}`);
    const { install = [], add = [], write = [], ignore = [], notes = [] } = tool.setup(join(root, place), { root, place, files, installed: !lacks });
    install.forEach((c) => out.push(`  Run:    ${c}${place && !c.startsWith('cd ') ? `   (in ${place}/)` : ''}`));
    for (const { path, where, content } of add) out.push(`  Add:    ${where} of ${place ? `${place}/` : ''}${path}`, ...content.split('\n').map((l) => `          ${l}`));
    for (const { path, content } of write) out.push(`  Write:  ${place ? `${place}/` : ''}${path}`, ...content.trimEnd().split('\n').map((l) => `          ${l}`));
    if (ignore.length) out.push(`  Ignore: add to ${place ? `${place}/` : ''}.gitignore: ${ignore.join('  ')}`);
    notes.forEach((n) => out.push(`  Note:   ${n}`));
    out.push('');
  }
  out.push('Then see that it works, with a small real run:  ppc mutation --check');
  return `${out.join('\n')}\n`;
}

const proofFile = (root) => join(ownFolder(root), 'mutation-check.json');
/** Whether a small run worked here, with the tools it was for: { tools } or null. It is of this clone, and no record of the project. */
export function proved(root) {
  try {
    const { tools } = JSON.parse(readFileSync(proofFile(root), 'utf8'));
    return Array.isArray(tools) ? { tools } : null;
  } catch {
    return null;
  }
}

/** The files to try first: those a test is named after, then the ones neither tiny nor long. */
function likely(root, files, globs) {
  let tests = [];
  try {
    tests = git(root, ['ls-files', '-z']).split('\0').filter((f) => f && isTestPath(f, globs.tests ?? [])).map((f) => basename(f).toLowerCase());
  } catch { /* outside git no test is known */ }
  const stem = (f) => basename(f, extname(f)).toLowerCase();
  const tested = (f) => (stem(f).length > 2 && tests.some((t) => t.includes(stem(f))) ? 0 : 1);
  const far = (f) => Math.abs(Math.log(Math.max(1, statSync(join(root, f)).size) / 1500));
  return [...files].sort((a, b) => tested(a) - tested(b) || far(a) - far(b) || a.localeCompare(b));
}

/**
 * A small real run per tool, on one file, and on two more when no test notices anything there: a tool that is set up wrong often says exactly
 * that, so it proves nothing. { ok, results: [{ tool, place, ok, file, killed, missed, seconds, why }] }.
 */
export function checkSetup(root, { files, command, globs = {}, runner, now = Date.now } = {}) {
  const all = files ?? measurable(root, globs);
  const groups = command ? [{ tool: { id: 'command', name: 'The command of the project' }, place: '', files: all }] : groupFiles(root, all).groups;
  const results = [];
  for (const { tool, place, files: own } of groups) {
    let last;
    for (const file of likely(root, own, globs).slice(0, 3)) {
      const from = now();
      const r = (runner ?? runMutation)(root, [file], undefined, { command });
      const seconds = Math.round((now() - from) / 1000);
      const killed = r.killed + r.timeout;
      last = { tool: tool.id, name: tool.name, place, file, killed, missed: r.survivors.length, seconds, ok: killed > 0, ...(r.unknown ? { why: r.unknown[0].why } : {}) };
      if (last.ok || r.unknown) break;
    }
    if (last) results.push(last);
  }
  // a module with no tests of its own is said, and does not make the tool one that does not work
  const ok = results.length > 0 && results.every((r) => r.ok || results.some((other) => other.ok && other.tool === r.tool));
  if (ok && !files) {
    mkdirSync(dirname(proofFile(root)), { recursive: true });
    writeFileSync(proofFile(root), `${JSON.stringify({ tools: [...new Set(results.map((r) => r.tool))] })}\n`, { mode: 0o600 });
  }
  return { ok, results };
}

export function renderCheck({ ok, results }) {
  if (!results.length) return 'There is no committed code to try it on.\n';
  const lines = results.map((r) => {
    const where = `${r.name}${r.place ? ` in ${r.place}/` : ''}`;
    if (r.ok) return `  works         ${where}: ${r.file}, ${r.killed} fault${r.killed === 1 ? '' : 's'} noticed and ${r.missed} not, in ${howLong(r.seconds)}`;
    if (r.why) return `  DOES NOT WORK ${where}: ${r.why}`;
    return `  NOT PROVED    ${where}: no test noticed any fault in ${r.file} (${r.missed} tried). Either no test runs that code, or the tool does not run the tests: look at its settings, or name a file the tests do run with --files`;
  });
  return `${lines.join('\n')}\n${ok ? `Mutation testing works here${results.every((r) => r.ok) ? '' : ', except where it says that it does not'}.` : 'Mutation testing is not ready: what it says could not be trusted.'}\n`;
}
