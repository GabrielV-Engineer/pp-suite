import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { git, isBookkeeping, projectPaths, resolve } from './gitmeasure.mjs';
import { isGeneratedPath, isTestPath } from './testpaths.mjs';

// The files a slice changed, for the person who looks after the agent worked on its own: read from git (the commits its audit names),
// never from the agent's memory, and written as markdown links, which Claude Code shows as links in the editor and in the terminal.

const START_WITH = 3;
const PLAIN_LIST = 5; // up to this many code files, one plain list says it all
const TESTS_NAMED = 3;

const PROSE = /\.(md|mdx|rst|adoc|txt)$/i;
/** What an agent obeys is not documentation: a change there changes what the project does. */
const INSTRUCTIONS = /(^|\/)(CLAUDE|CLAUDE\.local|AGENTS|GEMINI|SKILL)\.md$|^\.(claude|github|cursor)\//i;
const isDoc = (path) => PROSE.test(path) && !INSTRUCTIONS.test(path) && (!path.includes('/') || /(^|\/)docs?\//i.test(path) || /(^|\/)(README|CHANGELOG)[^/]*$/i.test(path));

const kindOf = (path, generated, tests) => (isGeneratedPath(path, generated) ? 'generated' : isTestPath(path, tests) ? 'test' : isDoc(path) ? 'docs' : 'code');

/** `status` and changed lines of every path of one commit. A move is a deletion and a creation; a binary counts 0 lines. */
function commitFiles(root, full) {
  const read = (format) => git(root, ['diff-tree', '--no-commit-id', format, '-r', '--root', '--no-renames', '-z', full]).split('\0').filter(Boolean);
  const names = read('--name-status');
  const status = new Map();
  for (let i = 0; i < names.length; i += 2) status.set(names[i + 1], names[i]);
  const records = read('--numstat').map((record) => record.split('\t'));
  const paths = projectPaths(root, records.map(([, , ...rest]) => rest.join('\t')));
  return records.map(([added, removed, ...rest], i) => ({ path: paths[i], letter: status.get(rest.join('\t')), added: Number(added) || 0, removed: Number(removed) || 0 }));
}

/**
 * What the commits changed between them, one entry per path: a file created and edited later is `created`, one created and deleted is
 * not there at all. The lines are the sum over the commits. `missing` are the commits this clone does not have.
 */
export function changedFiles(root, commits, { generated = [], tests = [] } = {}) {
  const missing = [];
  const found = [];
  for (const { sha } of commits) {
    const full = resolve(root, String(sha));
    if (full) found.push({ full, depth: Number(git(root, ['rev-list', '--count', full])) });
    else missing.push(String(sha));
  }
  // oldest first, whatever order the audit names them in: the first says whether the file was there, the last whether it still is
  found.sort((a, b) => a.depth - b.depth);
  const byPath = new Map();
  for (const { full } of found) {
    for (const f of commitFiles(root, full)) {
      if (isBookkeeping(f.path)) continue;
      const seen = byPath.get(f.path) ?? { first: f.letter, added: 0, removed: 0 };
      byPath.set(f.path, { first: seen.first, last: f.letter, added: seen.added + f.added, removed: seen.removed + f.removed });
    }
  }
  const files = [...byPath]
    .filter(([, f]) => !(f.first === 'A' && f.last === 'D'))
    .map(([path, f]) => ({
      path,
      status: f.last === 'D' ? 'deleted' : f.first === 'A' ? 'created' : 'modified',
      added: f.added,
      removed: f.removed,
      kind: kindOf(path, generated, tests),
      exists: existsSync(join(root, path)),
    }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files, missing, commits: found.map((c) => c.full) };
}

const visible = (text) => text.replace(/[\u0000-\u001f\u007f]/g, '?');
/** Markdown would eat these in a label; an underscore inside a word is safe, and reads better as it is. */
const label = (text) => visible(text).replace(/[\\`*[\]<>]/g, '\\$&').replace(/_/g, (u, i, all) => (/[a-z0-9]/i.test(all[i - 1] ?? '') && /[a-z0-9]/i.test(all[i + 1] ?? '') ? u : '\\_'));
const href = (path) => path.split('/').map((p) => encodeURIComponent(p).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))).join('/');
const link = (f, text = f.path) => (f.exists ? `[${label(text)}](${href(f.path)})` : `${label(text)} (no longer there)`);
const code = (path) => `\`${visible(path).replaceAll('`', "'")}\``;

const size = (f) => f.added + f.removed;
const bySize = (a, b) => size(b) - size(a) || (a.path < b.path ? -1 : 1);
const lines = (f) => `+${f.added} −${f.removed}`;
const sum = (files) => files.reduce((t, f) => ({ added: t.added + f.added, removed: t.removed + f.removed }), { added: 0, removed: 0 });
const STATES = ['created', 'modified', 'deleted'];
const counts = (files) => STATES.map((s) => [files.filter((f) => f.status === s).length, s]).filter(([n]) => n).map(([n, s]) => `${n} ${s}`).join(', ');
const only = (files, kind) => files.filter((f) => f.kind === kind);

function byFolder(files) {
  const folders = new Map();
  for (const f of files) {
    const folder = posix.dirname(f.path);
    folders.set(folder, [...(folders.get(folder) ?? []), f]);
  }
  return [...folders].map(([folder, list]) => [folder === '.' ? 'project root' : code(`${folder}/`), list]);
}

const missingLine = (missing) => (missing.length ? [`⚠ Incomplete: ${missing.length === 1 ? 'a commit' : `${missing.length} commits`} of this slice not in this clone (${missing.map((s) => s.slice(0, 10)).join(', ')}).`, ''] : []);

function testsLine(tests) {
  if (!tests.length) return '**Tests:** none changed';
  const created = tests.filter((f) => f.status === 'created').length;
  const modified = tests.filter((f) => f.status === 'modified').sort(bySize);
  const deleted = tests.filter((f) => f.status === 'deleted').length;
  const parts = [];
  if (created) parts.push(`${created} created`);
  // a test that existed and was changed to pass is what a person looks for first after an agent worked alone
  if (modified.length) {
    const more = modified.length - TESTS_NAMED;
    parts.push(`⚠ ${modified.length} existing modified: ${modified.slice(0, TESTS_NAMED).map((f) => `${link(f, posix.basename(f.path))} ${lines(f)}`).join(' · ')}${more > 0 ? ` and ${more} more` : ''}`);
  }
  if (deleted) parts.push(`⚠ ${deleted} deleted`);
  return `**Tests:** ${parts.join(' · ')}`;
}

/** The list for the chat when a slice closes, in layers: what to open first, the rest of the code, then the tests. */
export function renderChanges(id, { files, missing = [] }) {
  const main = only(files, 'code');
  const live = main.filter((f) => f.status !== 'deleted').sort(bySize);
  const states = new Set(main.map((f) => f.status));
  const said = states.size === 1 ? `all ${[...states][0]}` : counts(main);
  const out = [...missingLine(missing)];
  out.push(main.length ? `**${id}: ${main.length} code file${main.length === 1 ? '' : 's'}** (${main.length === 1 ? main[0].status : said}) · ${lines(sum(main))}` : `**${id}: no code files changed**`, '');
  const entry = (f, text) => `${link(f, text)} · ${f.status} · ${lines(f)}`;
  if (live.length && live.length <= PLAIN_LIST) {
    out.push(...live.map((f) => `- ${entry(f)}`), '');
  } else if (live.length) {
    out.push('**Start with** (most lines changed)', ...live.slice(0, START_WITH).map((f, i) => `${i + 1}. ${entry(f, posix.basename(f.path))}`), '');
    const rest = live.slice(START_WITH).sort((a, b) => (a.path < b.path ? -1 : 1));
    const mark = (f) => (f.status === 'created' && states.size > 1 ? ' (new)' : '');
    out.push('**The rest, by folder**', ...byFolder(rest).map(([folder, list]) => `- ${folder}: ${list.map((f) => `${link(f, posix.basename(f.path))}${mark(f)}`).join(' · ')}`), '');
  }
  const deleted = files.filter((f) => f.status === 'deleted');
  out.push(`**Deleted:** ${deleted.length ? deleted.map((f) => code(f.path)).join(' · ') : 'none'}`, '', testsLine(only(files, 'test')));
  for (const [kind, title] of [['docs', 'Documentation'], ['generated', 'Generated']]) {
    const list = only(files, kind);
    if (list.length) out.push('', `**${title}:** ${counts(list)}`);
  }
  out.push('', `Every file, and the command for the diff: \`ppc show ${id}\``);
  return out.join('\n');
}

/** Every file, for the card of a closed slice (`ppc show`). */
export function renderAllChanges({ files, missing = [], commits = [] }) {
  const out = ['Files it changed:', '', ...missingLine(missing)];
  for (const [kind, title] of [['code', 'Code'], ['test', 'Tests'], ['docs', 'Documentation'], ['generated', 'Generated']]) {
    const list = only(files, kind);
    if (!list.length) continue;
    out.push(`**${title}** (${counts(list)})`);
    out.push(...list.map((f) => `- ${f.status === 'deleted' ? code(f.path) : link(f)} · ${f.status} · ${lines(f)}`), '');
  }
  if (commits.length) out.push(`The diff, commit by commit:  git show ${commits.map((c) => c.slice(0, 10)).join(' ')}`);
  return out.join('\n').trimEnd();
}
