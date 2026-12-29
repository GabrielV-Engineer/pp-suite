import { execFileSync } from 'node:child_process';
import { matchesGlob } from './globs.mjs';
import { isGeneratedPath, isTestPath, generatedGlobs, testGlobs } from './testpaths.mjs';
import { readLocal, readShared } from './descriptions.mjs';

// The files that already exist in the components a slice touches, with the one-line description the map gives them when it has one.
// The slice card shows them while the slice is built, so the agent sees what is there before it writes a helper that exists already.
// Read from git and from the description files, never inferred by a model.

/** How many files the card lists one by one; past this it lists folders with a count. */
export const CARD_FILES = 25;

export const BOOKKEEPING = /^(\.sddpp|\.architect|\.specify|\.claude|floorplan)\//;

function listed(root) {
  try {
    const out = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
    return [...new Set(out.split('\0').filter(Boolean))];
  } catch {
    return null;
  }
}

function descriptions(root) {
  const out = new Map();
  for (const [file, e] of readShared(root).files) out.set(file, e.description);
  for (const e of readLocal(root)) if (e.kind === 'files') out.set(e.key, e.entry.description); // the clone holds what the agent wrote last
  return out;
}

/**
 * The code of these components: `[{ file, components, description }]` sorted by path, without tests, generated files and pp-suite's own
 * bookkeeping. A file two components claim is listed once, naming both. Null outside a git repository.
 */
export function filesOf(root, model, componentIds) {
  const files = listed(root);
  if (!files) return null;
  const wanted = new Set(componentIds);
  const components = (model.blueprint?.data.components ?? []).filter((c) => Array.isArray(c.paths));
  const generated = generatedGlobs(model.blueprint?.data);
  const testPaths = testGlobs(model.blueprint?.data);
  const described = descriptions(root);
  const out = [];
  for (const file of files.sort()) {
    if (BOOKKEEPING.test(file) || isTestPath(file, testPaths) || isGeneratedPath(file, generated)) continue;
    const owners = components.filter((c) => c.paths.some((p) => matchesGlob(p, file))).map((c) => c.id);
    const mine = owners.filter((id) => wanted.has(id));
    if (mine.length) out.push({ file, components: mine, description: described.get(file) ?? null });
  }
  return out;
}

const folderOf = (file) => (file.includes('/') ? `${file.slice(0, file.lastIndexOf('/'))}/` : './');

/** The card's lines: each file with its description, or past CARD_FILES each folder with its count, largest first. */
export function cardFiles(files, id) {
  if (files.length <= CARD_FILES) return files.map((f) => `      - ${f.file}${f.description ? ` — ${f.description}` : ''}`);
  const count = new Map();
  for (const f of files) count.set(folderOf(f.file), (count.get(folderOf(f.file)) ?? 0) + 1);
  const folders = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const shown = folders.slice(0, CARD_FILES).map(([dir, n]) => `      - ${dir} (${n} file${n === 1 ? '' : 's'})`);
  const more = folders.length > CARD_FILES ? ` and ${folders.length - CARD_FILES} more folders` : '';
  return [...shown, `      ppc show ${id} --files lists every file${more ? ` (${more.trim()})` : ''}.`];
}
