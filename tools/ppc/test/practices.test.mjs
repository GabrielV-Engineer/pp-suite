import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plan } from '../src/install.mjs';
import { loadProject } from '../src/load.mjs';
import { AREAS, PHASES, personalDir, practicesFor, renderPhase } from '../src/practices.mjs';
import { shortSkills, skillDrift, skillsWarning } from '../src/skills.mjs';
import { CLI, repo } from './helpers.mjs';

// docs/practices.md: how a phase is done by default was text inside the skills, which `ppc init --update` writes again, so nobody could change
// it. Each area is now a file; the project's replaces the person's, and the person's replaces the one pp-suite ships.

const SUITE = fileURLToPath(new URL('../../../', import.meta.url)).replace(/\/$/, '');
const COMMAND = (name) => readFileSync(join(SUITE, `sdd-pp/extension/sddpp-cycle/commands/${name}.md`), 'utf8');
const put = (base, path, text) => {
  mkdirSync(dirname(join(base, path)), { recursive: true });
  writeFileSync(join(base, path), text);
};
const PROJECT = (area) => `.sddpp/practices/${area}.md`;
const PERSONAL = (area) => `.config/pp-suite/practices/${area}.md`;
/** A project and a home of its own, so no test reads the practices of the machine it runs on. */
function setup(t, { started = null } = {}) {
  const r = repo(t);
  const home = mkdtempSync(join(tmpdir(), 'ppc-home-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home };
  const ppc = (...args) => spawnSync('node', [CLI, ...args], { cwd: r.dir, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } });
  if (started) assert.equal(ppc('start', started).status, 0);
  return { ...r, home, env, ppc, of: (phase) => practicesFor(loadProject(r.dir), phase, { env }) };
}
const from = (list) => Object.fromEntries(list.map((p) => [p.area, p.from]));

test('the first that exists is used, whole: the project, then the person, then the default', (t) => {
  const p = setup(t);
  assert.equal(from(p.of('build')).tests, 'default');
  put(p.home, PERSONAL('tests'), 'Mine: property tests.\n');
  assert.equal(from(p.of('build')).tests, 'personal');
  put(p.dir, PROJECT('tests'), 'Ours: Given/When/Then.\n');
  const tests = p.of('build').find((x) => x.area === 'tests');
  assert.deepEqual([tests.from, tests.text], ['project', 'Ours: Given/When/Then.']);
  const text = renderPhase('build', p.of('build'));
  assert.match(text, /Ours: Given\/When\/Then/);
  assert.doesNotMatch(text, /property tests|watch it fail/, 'neither the personal one nor the default is mixed in');
  rmSync(join(p.dir, PROJECT('tests')));
  rmSync(join(p.home, PERSONAL('tests')));
  assert.equal(from(p.of('build')).tests, 'default', 'deleting the file brings the default back');
});

test('an empty file is not a practice', (t) => {
  const p = setup(t);
  put(p.dir, PROJECT('tests'), '\n  \n');
  assert.equal(from(p.of('build')).tests, 'default');
});

test('the personal folder follows XDG_CONFIG_HOME, and none is read when the machine names no home', () => {
  assert.equal(personalDir({ HOME: '/h' }), '/h/.config/pp-suite/practices');
  assert.equal(personalDir({ HOME: '/h', XDG_CONFIG_HOME: '/x' }), '/x/pp-suite/practices');
  assert.equal(personalDir({}), null);
});

test('each phase reads its own areas', (t) => {
  const p = setup(t);
  for (const area of AREAS) put(p.dir, PROJECT(area.id), `own ${area.id}\n`);
  const areas = (phase) => p.of(phase).map((x) => x.area).sort();
  assert.deepEqual(areas('plan'), ['planning']);
  assert.deepEqual(areas('red'), ['tests']);
  assert.deepEqual(areas('green'), ['code']);
  assert.deepEqual(areas('design'), ['frontend']);
  assert.deepEqual(areas('check'), ['review']);
  assert.throws(() => p.of('nope'), /unknown phase nope/);
});

test('with a slice in progress, an area tied to components is read only when the slice touches one', (t) => {
  const p = setup(t, { started: 'SL-001' });
  for (const id of ['security', 'observability', 'frontend']) put(p.dir, PROJECT(id), `own ${id}\n`);
  const areas = () => p.of('build').map((x) => x.area);
  assert.ok(['security', 'observability', 'frontend'].every((a) => areas().includes(a)), areas().join(' '));
  const file = '.sddpp/slices/SL-001-deployable-skeleton.md';
  const only = (c) => writeFileSync(join(p.dir, file), readFileSync(join(p.dir, file), 'utf8').replace(/^components: .*/m, `components: [${c}]`));
  only('frontend');
  assert.ok(areas().includes('frontend') && !areas().includes('security') && !areas().includes('observability'), areas().join(' '));
  only('database');
  assert.ok(areas().includes('security') && !areas().includes('frontend'), areas().join(' '));
});

test('an area with no default of its own is said only when someone wrote one', (t) => {
  const p = setup(t, { started: 'SL-001' });
  assert.deepEqual(from(p.of('build')), { code: 'default', tests: 'default' });
  assert.deepEqual(from(p.of('audit')), {}, 'the audit hears of practices only when they are the person\'s');
});

// The strategy left the skills word for word, so a project that customises nothing is told what it was told before.
const SAID_BEFORE = {
  build: ['Before you write a function, read "Existing files" on the card', 'abstraction for a case that does not exist yet', 'Nothing hardcoded that varies per environment', 'in small steps: write a test that expresses it, watch it fail for the right reason, write the least code that passes it, run all the tests'],
  red: ['Write at least one test per acceptance criterion, named after it (`AC-1`, `AC-2`, ...)', 'through the public interface (an HTTP endpoint, an exported function), never internals'],
  green: ['Before you write a function, read "Existing files" on the card', 'abstraction for a case that does not exist yet', 'Nothing hardcoded that varies per environment'],
  plan: ['**A risk may go first, openly.**', 'Write them as "Given ..., when ..., then ..."', 'ordered by its priority (must, then should, then could)'],
  check: ['**Vague criteria.**', '**Out of scope that does not hold.**', '**Drift in names.**', '**Kept additions.**'],
  design: ['## 1. Decide the direction before drawing', '## 5. Every state is drawn'],
};
const flat = (text) => text.replace(/\s+/g, ' ');
for (const [phase, phrases] of Object.entries(SAID_BEFORE)) {
  test(`by default, ${phase} still reads the strategy the skill used to carry`, (t) => {
    const text = flat(renderPhase(phase, setup(t).of(phase)));
    for (const phrase of phrases) assert.ok(text.includes(phrase), phrase);
  });
}

const READERS = { build: 'build', red: 'red', green: 'green', refactor: 'refactor', slices: 'plan', audit: 'audit', release: 'release', incidents: 'incidents', analyze: 'check', clarify: 'check', converge: 'check' };
test('every phase asks ppc for its practices, in the same words, and keeps the protections in the skill', () => {
  const RULE = readFileSync(join(SUITE, 'sdd-pp/shared/practices.md'), 'utf8').trim();
  for (const [name, phase] of Object.entries(READERS)) assert.ok(COMMAND(name).includes(RULE.replace('<phase>', phase)), name);
  assert.ok(readFileSync(join(SUITE, 'architect-pp/extension/commands/ui.md'), 'utf8').includes(RULE.replace('<phase>', 'design')), 'ui');
  for (const phase of new Set([...Object.values(READERS), 'design'])) assert.ok(PHASES.includes(phase), phase);
  assert.match(COMMAND('build'), /never weaken, delete or skip a test/);
  assert.match(COMMAND('build'), /C13/);
  assert.match(COMMAND('green'), /tests are \*\*locked\*\*/);
  assert.match(COMMAND('red'), /They must \*\*fail, and for the right reason\*\*/);
  assert.doesNotMatch(COMMAND('build'), /Reuse before you write/, 'one source: the strategy is in the practice');
});

test('ppc practices --for prints the practice in force and where it is; a personal one says it stays on this machine', (t) => {
  const p = setup(t);
  put(p.home, PERSONAL('tests'), 'Mine: property tests.\n');
  const out = p.ppc('practices', '--for', 'build');
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /Mine: property tests/);
  assert.match(out.stdout, /personal.*do not copy/i);
  const json = JSON.parse(p.ppc('practices', '--for', 'build', '--json').stdout);
  assert.deepEqual(from(json), { code: 'default', tests: 'personal' });
});

test('ppc practices lists every area, names a file nobody reads, and prints one area whole', (t) => {
  const p = setup(t);
  put(p.dir, PROJECT('tests'), 'Ours: Given/When/Then.\n');
  put(p.dir, PROJECT('test'), 'A name that is no area.\n');
  const list = p.ppc('practices').stdout;
  for (const area of AREAS) assert.match(list, new RegExp(`^  ${area.id}\\b`, 'm'));
  assert.match(list, /tests +project +\.sddpp\/practices\/tests\.md/);
  assert.match(list, /test\.md is not an area/);
  assert.match(p.ppc('practices', 'tests').stdout, /Ours: Given/);
  assert.match(p.ppc('practices', 'tests', '--default').stdout, /watch it fail/, 'the default can be read next to it');
  assert.equal(p.ppc('practices', 'nope').status, 2);
  assert.equal(p.ppc('practices', '--for', 'nope').status, 2);
});

test('the slice card names the practices someone wrote, and is silent about the defaults', (t) => {
  const p = setup(t);
  assert.doesNotMatch(p.ppc('show', 'SL-001').stdout, /Practices/);
  put(p.dir, PROJECT('tests'), 'Ours.\n');
  put(p.home, PERSONAL('code'), 'SECRET-WORDS of mine.\n');
  const card = p.ppc('show', 'SL-001').stdout;
  assert.match(card, /Practices:/);
  assert.match(card, /tests \(project\): \.sddpp\/practices\/tests\.md/);
  assert.match(card, /code \(yours, on this machine\)/);
  assert.doesNotMatch(card, /SECRET-WORDS/, 'the card never copies a personal practice');
});

test('/pp-practices asks whose it is, shows it before writing it, and leaves the decisions and protections alone', () => {
  const text = COMMAND('practices');
  for (const scope of [/just this time/i, /this project/i, /for me/i]) assert.match(text, scope);
  assert.match(text, /AskUserQuestion/);
  assert.match(text, /test_paths/);
  assert.match(text, /test_policy/);
  assert.match(text, /ppc practices <area> --default/);
  assert.match(shortSkills(SUITE).find((s) => s.name === 'pp-practices').content, /^description: .*chat/m, 'Claude can choose it when the person says it in the chat');
});

// Claude Code runs a person's own skill before a project's with the same name.
test('a personal skill that takes the place of one of pp-suite\'s is said at the session start', (t) => {
  const p = setup(t);
  for (const sk of [{ name: 'pp', content: readFileSync(join(SUITE, 'sdd-pp/skills/pp/SKILL.md'), 'utf8') }, ...shortSkills(SUITE)]) put(p.dir, `.claude/skills/${sk.name}/SKILL.md`, sk.content);
  assert.equal(skillsWarning(p.dir, [], { all: true, suite: SUITE, env: p.env }), '');
  put(p.home, '.claude/skills/pp-build/SKILL.md', 'mine');
  put(p.home, '.claude/skills/deploy/SKILL.md', 'unrelated');
  assert.deepEqual(skillDrift(p.dir, SUITE, p.env).shadowed, ['pp-build']);
  const text = skillsWarning(p.dir, [], { all: true, suite: SUITE, env: p.env });
  assert.match(text, /\/pp-build/);
  assert.match(text, /\/pp-practices/, 'and it says where to put the change instead');
  assert.equal(skillsWarning(p.dir, [], { suite: SUITE, env: p.env }), '', 'not at every ppc next');
});

test('ppc init says it too, and says nothing when there is none', (t) => {
  const p = setup(t);
  const checks = () => plan(p.dir, { suite: SUITE, probe: () => null, nodeVersion: process.version, home: p.home }).checks.find((c) => c.id === 'shadowed-skills');
  assert.equal(checks(), undefined);
  put(p.home, '.claude/skills/pp-build/SKILL.md', 'mine');
  assert.match(checks().found, /\/pp-build/);
});
