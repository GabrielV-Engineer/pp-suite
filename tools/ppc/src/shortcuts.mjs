import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendDebt, nextDebtId } from './debtfile.mjs';
import { BOOKKEEPING } from './fileindex.mjs';
import { matchesGlob } from './globs.mjs';
import { LifecycleError, ensureValid, loadValid, transact } from './lifecycle.mjs';
import { loadProject } from './load.mjs';

// A `shortcut: <the limit>, <when to upgrade>` comment marks a simplification left on purpose, the convention Ponytail uses (its older
// form is `ponytail:`). The ones a slice's commits added, and that are still in the code, are offered at its close as proposed debt,
// one entry per component, so a deferral does not quietly become permanent. A person decides which become debt (docs/tools.md).
// Read from git by fixed patterns, in any language with one of these comment markers; never by a model.

const MARK = /(?:^|\s)(?:<!--|\/\/|\/\*|--|#|;)\s?(?:shortcut|ponytail):(.*)$/i;

/** `{ ceiling, upgrade }` from one line, or null when it has no shortcut comment. `upgrade` is null when no trigger is named. */
export function parseShortcut(line) {
  const m = MARK.exec(String(line));
  if (!m) return null;
  const body = m[1].replace(/\s*(\*\/|-->)\s*$/, '').trim();
  const comma = body.indexOf(',');
  const ceiling = (comma < 0 ? body : body.slice(0, comma)).trim();
  if (!ceiling) return null;
  const upgrade = comma < 0 ? '' : body.slice(comma + 1).trim();
  return { ceiling, upgrade: upgrade || null };
}

const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });

/** The slice's commits, oldest first: its audit's once it is closed, otherwise those whose subject is `type(<id>)`. */
function commitsOf(root, slice) {
  if (slice.audit?.commits?.length) return slice.audit.commits.map((c) => c.sha);
  const own = new RegExp(`^\\w+\\(${slice.id}\\)`);
  return git(root, ['log', '--reverse', '--format=%H %s']).split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]).filter(([, s]) => own.test(s)).map(([sha]) => sha);
}

/** The lines a commit added, as `{ file, text }`. */
function addedLines(root, sha) {
  const out = [];
  let file = null;
  for (const line of git(root, ['show', '--relative', '-U0', '--format=', '--no-color', '--no-renames', sha]).split('\n')) {
    if (line.startsWith('+++ ')) file = line === '+++ /dev/null' ? null : line.slice(6);
    else if (file && line.startsWith('+')) out.push({ file, text: line.slice(1) });
  }
  return out;
}

/**
 * The shortcuts a slice added that are still in the code: `[{ file, line, ceiling, upgrade, components }]` by file and line, `line` being
 * where it is now. One added and later removed by the same slice is not listed; one that was there before the slice is not its own.
 */
export function shortcutsOf(root, model, id) {
  const slice = model.slices.find((s) => s.data.id === id)?.data;
  if (!slice) throw new LifecycleError(`unknown slice ${id}`);
  const components = (model.blueprint?.data.components ?? []).filter((c) => Array.isArray(c.paths));
  const added = commitsOf(root, slice).flatMap((sha) => addedLines(root, sha)).filter((a) => !BOOKKEEPING.test(a.file) && parseShortcut(a.text));
  const found = new Map();
  const used = new Set();
  for (const a of added) {
    const abs = join(root, a.file);
    if (!existsSync(abs)) continue;
    const lines = readFileSync(abs, 'utf8').split('\n');
    const index = lines.findIndex((l, i) => l.trim() === a.text.trim() && !used.has(`${a.file}:${i + 1}`));
    if (index < 0) continue;
    const key = `${a.file}:${index + 1}`;
    used.add(key);
    found.set(key, { file: a.file, line: index + 1, ...parseShortcut(a.text), components: components.filter((c) => c.paths.some((p) => matchesGlob(p, a.file))).map((c) => c.id) });
  }
  return [...found.values()].sort((x, y) => x.file.localeCompare(y.file) || x.line - y.line);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Write the shortcuts a slice added as proposed debt, one entry per component (the first that claims the file), after the person chose
 * them in the panel: all, or `only` the ones named `file:line`. A component that already has an open entry for this slice's shortcuts
 * gets no second one. All or nothing: an unknown `file:line` or an invalid result writes nothing.
 */
export function proposeShortcutDebt(root, id, { only, today = new Date().toISOString().slice(0, 10) } = {}) {
  return transact(root, () => {
    const model = loadValid(root);
    let items = shortcutsOf(root, model, id);
    if (only) {
      const byKey = new Map(items.map((s) => [`${s.file}:${s.line}`, s]));
      for (const key of only) if (!byKey.has(key)) throw new LifecycleError(`${key} is not a shortcut ${id} added (ppc shortcuts ${id} lists them)`);
      items = [...new Set(only)].map((key) => byKey.get(key));
    }
    const unowned = items.filter((s) => !s.components.length);
    const groups = new Map();
    for (const s of items.filter((x) => x.components.length)) groups.set(s.components[0], [...(groups.get(s.components[0]) ?? []), s]);
    const created = [];
    const kept = [];
    for (const [component, list] of groups) {
      const current = loadProject(root);
      const open = current.debt.flatMap((d) => d.data.entries).find((e) => e.component === component && e.origin?.type === 'shortcut' && e.origin.ref === id && !['paid', 'dropped'].includes(e.status));
      if (open) {
        kept.push(open.id);
        continue;
      }
      const silent = list.some((s) => !s.upgrade);
      const upgrades = list.filter((s) => s.upgrade).map((s) => s.upgrade);
      const entryId = appendDebt(root, current, {
        id: nextDebtId(root, current, component),
        component,
        title: `${plural(list.length, 'shortcut')} ${id} left in ${component}`,
        description: `${id} left ${list.length === 1 ? 'a deliberate shortcut' : `${list.length} deliberate shortcuts`} in ${component}, each naming its limit: ${list.map((s) => `${s.file}:${s.line} ${s.ceiling} (${s.upgrade ? `upgrade: ${s.upgrade}` : 'no trigger named'})`).join('; ')}.`,
        kind: 'design',
        origin: { type: 'shortcut', ref: id },
        created: today,
        proposed_by: 'ai',
        cost_of_delay: silent
          ? { level: 'medium', rationale: 'A shortcut that names no trigger is the one nobody comes back to.' }
          : { level: 'low', rationale: 'Each shortcut names when it stops being enough; until then it costs nothing.' },
        trigger: upgrades.length ? `When one of these is due: ${upgrades.join('; ')}.` : 'When the code it simplifies changes again; no comment names a trigger.',
        status: 'proposed',
      });
      created.push({ id: entryId, component, count: list.length });
    }
    if (created.length) ensureValid(root);
    return { created, kept, unowned };
  });
}

/** What `ppc shortcuts <slice>` prints. */
export function renderShortcuts(id, items) {
  if (!items.length) return `No shortcut was added by ${id}.\n`;
  const width = Math.max(...items.map((s) => `${s.file}:${s.line}`.length)) + 2;
  const lines = items.map((s) => `${`${s.file}:${s.line}`.padEnd(width)}${s.ceiling} -> ${s.upgrade ?? 'no trigger named'}${s.components.length ? '' : '  (no component claims this file)'}`);
  const silent = items.filter((s) => !s.upgrade).length;
  return `${lines.join('\n')}\n\n${plural(items.length, 'shortcut')}, ${silent} with no trigger.\nTrack them as debt: put it to the person (all, pick, none), then ppc shortcuts ${id} --propose-debt [--only <file:line>,...]\n`;
}
