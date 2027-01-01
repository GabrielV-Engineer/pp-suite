import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BY_ID } from './standards.mjs';

// How each kind of work is done (docs/practices.md). The strategy used to be text inside the skills, which `ppc init --update` writes again, so
// nobody could change it. Each area is a file: the project's, else the person's, else the one pp-suite ships. The first that exists is used
// whole; ppc picks it, not the model, because two instructions that disagree are followed at random.

const SUITE = fileURLToPath(new URL('../../..', import.meta.url));
export const PROJECT_DIR = '.sddpp/practices';
export const PHASES = ['plan', 'design', 'build', 'red', 'green', 'refactor', 'check', 'audit', 'release', 'incidents'];

/**
 * `phases`: where a practice someone wrote is read. `defaults`: where pp-suite's own is; fewer, so a project that customizes nothing reads what
 * the skills used to say and no more. `components`: while a slice is built, the area is read only if the slice touches one of these kinds.
 */
export const AREAS = [
  { id: 'planning', what: 'how slices are cut, ordered and described', file: 'sdd-pp/practices/planning.md', phases: ['plan'], defaults: ['plan'] },
  { id: 'code', what: 'how production code is written', file: 'sdd-pp/practices/code.md', phases: ['build', 'green', 'refactor'], defaults: ['build', 'green'] },
  { id: 'tests', what: 'which tests, in what style and order', file: 'sdd-pp/practices/tests.md', phases: ['build', 'red', 'refactor'], defaults: ['build', 'red'] },
  { id: 'data', what: 'how the database is designed, changed and read', file: 'sdd-pp/practices/data.md', phases: ['build', 'green', 'audit'], defaults: [], components: ['database'] },
  { id: 'security', what: 'how security is built and checked', file: 'sdd-pp/practices/security.md', phases: ['build', 'green', 'audit'], defaults: [], components: BY_ID.get('security').components },
  { id: 'observability', what: 'how logs, metrics and errors are done', file: 'sdd-pp/practices/observability.md', phases: ['build', 'green', 'audit'], defaults: [], components: BY_ID.get('observability').components },
  { id: 'frontend', what: 'how screens are designed and built', file: 'architect-pp/extension/design-guide.md', phases: ['design', 'build', 'green'], defaults: ['design'], components: ['frontend'] },
  { id: 'review', what: 'what a review looks for', file: 'sdd-pp/practices/review.md', phases: ['check', 'audit'], defaults: ['check'] },
  { id: 'operations', what: 'how a version is deployed, what is looked at after and what is urgent', file: 'sdd-pp/practices/operations.md', phases: ['release'], defaults: ['release'] },
  { id: 'incidents', what: 'which errors in service matter and how soon', file: 'sdd-pp/practices/incidents.md', phases: ['incidents'], defaults: ['incidents'] },
];
const AREA = new Map(AREAS.map((a) => [a.id, a]));

/** Where a person keeps the practices they use in every project; null when the machine names no home. */
export function personalDir(env = process.env) {
  const base = env.XDG_CONFIG_HOME || (env.HOME ? join(env.HOME, '.config') : null);
  return base ? join(base, 'pp-suite', 'practices') : null;
}

const readText = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');

/** Where a practice of the area can be written, the one that wins first. */
export function placesOf(root, id, { env = process.env } = {}) {
  const mine = personalDir(env);
  return [
    { from: 'project', file: `${PROJECT_DIR}/${id}.md`, path: join(root, PROJECT_DIR, `${id}.md`) },
    ...(mine ? [{ from: 'personal', file: join(mine, `${id}.md`), path: join(mine, `${id}.md`) }] : []),
  ];
}

/** What is written in each place, '' where nothing is. */
export const writtenIn = (root, id, options) => Object.fromEntries(placesOf(root, id, options).map(({ from, path }) => [from, readText(path)]));

/** Write a practice in one place, or take it out with an empty text. */
export function writePractice(root, id, from, text, options) {
  const { path } = placesOf(root, id, options).find((p) => p.from === from);
  if (!text.trim()) return rmSync(path, { force: true });
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${text.trim()}\n`);
}

/** The practice in force for one area. An empty file is not a practice. */
export function practiceOf(root, id, options) {
  for (const { path, ...place } of placesOf(root, id, options)) {
    const text = readText(path);
    if (text) return { area: id, ...place, text };
  }
  return defaultPractice(id);
}

export function defaultPractice(id) {
  const file = join(SUITE, AREA.get(id).file);
  return { area: id, from: 'default', file, text: readText(file) };
}

/** The kinds of the components a slice touches. */
function kindsOf(model, slice) {
  const kinds = new Map((model.blueprint?.data.components ?? []).map((c) => [c.id, c.kind]));
  return new Set((slice?.components ?? []).map((c) => kinds.get(c)));
}
const touches = (area, kinds) => !area.components || area.components.some((k) => kinds.has(k));

/** What a phase reads, in the order of AREAS. */
export function practicesFor(model, phase, options = {}) {
  if (!PHASES.includes(phase)) throw new Error(`unknown phase ${phase}: use ${PHASES.join(', ')}`);
  const kinds = kindsOf(model, model.slices.find((s) => s.data.status === 'in_progress')?.data);
  return AREAS.filter((a) => a.phases.includes(phase) && (phase === 'design' || touches(a, kinds)))
    .map((a) => practiceOf(model.root, a.id, options))
    .filter((p) => p.from !== 'default' || AREA.get(p.area).defaults.includes(phase));
}

/** The practices someone wrote that this slice will be built with, for its card: the area and the place, never the text. */
export function ownPractices(model, slice, options = {}) {
  const kinds = kindsOf(model, slice);
  return AREAS.filter((a) => a.phases.some((p) => ['build', 'red', 'green', 'audit'].includes(p)) && touches(a, kinds))
    .map((a) => practiceOf(model.root, a.id, options))
    .filter((p) => p.from !== 'default');
}

const FROM = {
  project: (p) => `this project's, ${p.file}`,
  personal: (p) => `personal, ${p.file}; follow it, do not copy its text into the repository, a commit or an audit`,
  default: () => "pp-suite's default",
};
export const renderPractice = (p) => `=== ${p.area} (${FROM[p.from](p)}) ===\n\n${p.text}\n`;

export function renderPhase(phase, list) {
  if (!list.length) return `No practice applies to ${phase}: follow the skill as it is.\n`;
  return `How this work is done (${phase}). It never removes an approval, a locked test, the test policy, the cycle or the budget.\n\n${list.map(renderPractice).join('\n')}`;
}

/** Every area with the practice in force, and the files in a practices folder that no area reads (a typo would otherwise be silent). */
export function renderAreas(root, { env = process.env } = {}) {
  const rows = AREAS.map((a) => {
    const p = practiceOf(root, a.id, { env });
    return `  ${a.id.padEnd(15)}${p.from.padEnd(10)}${p.from === 'default' ? a.what : `${p.file}  (${a.what})`}`;
  });
  const stray = [join(root, PROJECT_DIR), personalDir(env)].filter((d) => d && existsSync(d))
    .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.md') && !AREA.has(f.slice(0, -3))).map((f) => `  ${f} is not an area: nothing reads ${join(d, f)}`));
  return `${rows.join('\n')}\n${stray.length ? `\n${stray.join('\n')}\n` : ''}\nChange one by saying it in the chat, or with /pp-practices <area>. Read one: ppc practices <area> [--default].\n`;
}
