import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { SHORT_SKILLS, HOOKS, shortSkills, longSkillNames, skillDrift, skillsWarning, skillCommands } from '../src/skills.mjs';

const SUITE = fileURLToPath(new URL('../../../', import.meta.url)).replace(/\/$/, '');
const frontmatter = (text) => parse(text.match(/^---\n([\s\S]*?)\n---\n/)[1]);
const body = (file) => readFileSync(join(SUITE, file), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');

// The owner's decision (2026-11-12), option A: short names in the style of Spec Kit (/speckit-specify, -plan, -implement), one per
// phase, instead of /speckit-sddpp-cycle-build and the like.
test('the short commands are the nine of option A', () => {
  assert.deepEqual(shortSkills(SUITE).map((s) => s.name), ['pp-design', 'pp-standards', 'pp-tools', 'pp-practices', 'pp-experience', 'pp-plan', 'pp-build', 'pp-check', 'pp-audit', 'pp-pr', 'pp-release', 'pp-incidents', 'pp-maturity', 'pp-change', 'pp-red', 'pp-green', 'pp-refactor']);
});

test('each short command is a skill whose body is the extension command it stands for, so there is one source', () => {
  for (const skill of shortSkills(SUITE)) {
    const meta = frontmatter(skill.content);
    assert.equal(meta.name, skill.name);
    assert.ok(meta.description.length > 20, `${skill.name} says what it does`);
    for (const part of SHORT_SKILLS.find((s) => s.name === skill.name).parts) {
      assert.ok(skill.content.includes(body(part.file).trim()), `${skill.name} carries ${part.file}`);
    }
  }
});

// Claude Code applies a skill's `effort` when the model invokes it with the Skill tool (fixed in 2.1.295, the `skill_effort` pin in
// install/versions.json); `model` does not apply then, so it is never set. Decided 2026-12-11: high where the work is design or a plan,
// whose mistakes every later slice pays for, and the session's own effort everywhere else.
test('the commands that design, plan or change the design run at high effort, and no other sets one', () => {
  const effort = Object.fromEntries(shortSkills(SUITE).map((s) => [s.name, frontmatter(s.content).effort]));
  assert.deepEqual(Object.entries(effort).filter(([, e]) => e !== undefined), [['pp-design', 'high'], ['pp-plan', 'high'], ['pp-change', 'high']]);
  for (const s of shortSkills(SUITE)) assert.equal(frontmatter(s.content).model, undefined, s.name);
});

test('a command that does several things says which part to do, by the word passed or by the state', () => {
  for (const skill of shortSkills(SUITE).filter((s) => SHORT_SKILLS.find((x) => x.name === s.name).parts.length > 1)) {
    const spec = SHORT_SKILLS.find((x) => x.name === skill.name);
    assert.match(skill.content, /^## Which part$/m, skill.name);
    for (const part of spec.parts) assert.ok(skill.content.includes(`\`${part.word}\``), `${skill.name} names the word ${part.word}`);
    assert.match(frontmatter(skill.content)['argument-hint'], new RegExp(spec.parts.map((p) => p.word).join(' \\| ')));
  }
});

test('no short command names a long one: they point at each other by the short names', () => {
  for (const skill of shortSkills(SUITE)) assert.doesNotMatch(skill.content, /speckit-(sddpp|architect)/, skill.name);
});

test('every command of the extensions is in exactly one short command, except the hooks, which are in none', () => {
  const long = longSkillNames(SUITE);
  assert.ok(long.includes('speckit-sddpp-cycle-build') && long.includes('speckit-architect-pp-handoff') && long.includes('speckit-sddpp-guard-pre-tool'));
  const covered = SHORT_SKILLS.flatMap((s) => s.parts.map((p) => p.command));
  for (const name of long) {
    const hook = HOOKS.includes(name);
    assert.equal(covered.filter((c) => c === name).length, hook ? 0 : 1, name);
  }
  assert.equal(new Set(covered).size, covered.length);
});

// /pp runs the skill that `ppc next --json` names with the Skill tool, which takes a name without the slash and the arguments apart.
test('next --json names the skill without the slash, and passes the words after it as args', async () => {
  const { nextJson } = await import('../src/next.mjs');
  const step = (command) => nextJson({ headline: 'h', actions: [{ who: 'agent', what: 'x', command }], waiting: [], changes: [], blocked: [] });
  assert.deepEqual([step('/pp-design cuts').skill, step('/pp-design cuts').args], ['pp-design', 'cuts']);
  assert.deepEqual([step('/pp-build').skill, step('/pp-build').args], ['pp-build', null]);
  assert.deepEqual([step('/pp-change CR-0006').skill, step('/pp-change CR-0006').args], ['pp-change', 'CR-0006']);
  const names = shortSkills(SUITE).map((s) => s.name);
  for (const command of ['/pp-build', '/pp-audit', '/pp-red', '/pp-green', '/pp-refactor', '/pp-plan', '/pp-design', '/pp-change']) assert.ok(names.includes(step(command).skill), command);
});

// ── a command that ppc prints must be one the project can run (found in the first real project, RV-001 and RV-002) ───
// `ppc` is the checkout, the skills are a copy made at the last `ppc init --apply --update`: a skill added since is named by `ppc` and missing there.
const installed = (t, { except = [], edit = [] } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-skills-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const all = [{ name: 'pp', content: readFileSync(join(SUITE, 'sdd-pp/skills/pp/SKILL.md'), 'utf8') }, ...shortSkills(SUITE)];
  for (const sk of all.filter((x) => !except.includes(x.name))) {
    mkdirSync(join(dir, '.claude/skills', sk.name), { recursive: true });
    writeFileSync(join(dir, '.claude/skills', sk.name, 'SKILL.md'), edit.includes(sk.name) ? `${sk.content}\nedited by hand\n` : sk.content);
  }
  return dir;
};

test('skill drift: nothing to say where pp-suite is not installed at all, or where every command is what this pp-suite writes', (t) => {
  const bare = mkdtempSync(join(tmpdir(), 'ppc-bare-'));
  t.after(() => rmSync(bare, { recursive: true, force: true }));
  assert.deepEqual(skillDrift(bare, SUITE, {}), { installed: false, missing: [], differs: [], shadowed: [] });
  assert.equal(skillsWarning(bare, ['/pp-experience RV-001'], { all: true, suite: SUITE, env: {} }), '');
  const dir = installed(t);
  assert.deepEqual(skillDrift(dir, SUITE, {}), { installed: true, missing: [], differs: [], shadowed: [] });
  assert.equal(skillsWarning(dir, ['/pp-experience RV-001'], { all: true, suite: SUITE, env: {} }), '');
});

test('skill warning: a command the next step names that is not installed is said, with how to install it', (t) => {
  const dir = installed(t, { except: ['pp-experience'] });
  const text = skillsWarning(dir, ['ppc start SL-001', '/pp-experience RV-001'], { suite: SUITE, env: {} });
  assert.match(text, /^pp-suite WARNING: \/pp-experience is named by the next step but is not installed/);
  assert.match(text, /ppc init --apply --update/);
  assert.match(text, /chore commit/);
  assert.equal(skillsWarning(dir, ['/pp-plan'], { suite: SUITE, env: {} }), '', 'a missing skill nobody names is not said at every `ppc next`');
});

test('skill warning: at the start of a session, any missing or different command is said by name', (t) => {
  const dir = installed(t, { except: ['pp-experience', 'pp-tools'], edit: ['pp-build'] });
  assert.deepEqual(skillDrift(dir, SUITE, {}), { installed: true, missing: ['pp-tools', 'pp-experience'], differs: ['pp-build'], shadowed: [] });
  const text = skillsWarning(dir, [], { all: true, suite: SUITE, env: {} });
  assert.match(text, /missing: \/pp-tools, \/pp-experience; different: \/pp-build/);
  assert.match(text, /ppc init --apply --update/);
});

test('skill warning: the commands of a next step are read from its actions, what waits and the design changes', () => {
  const next = { actions: [{ command: '/pp-plan CAP-001' }], waiting: [{ command: 'ppc approve SL-001' }, { command: '/pp-experience RV-001' }], changes: [{ what: 'no command' }] };
  assert.deepEqual(skillCommands(next), ['/pp-plan CAP-001', 'ppc approve SL-001', '/pp-experience RV-001']);
});

test('every /pp-… command that ppc prints is one of the short commands it installs', () => {
  // /pp-settings is not a skill: the settings panel registers it
  const panel = JSON.parse(readFileSync(new URL('../../../sdd-pp/mods/pp-settings/.claude-plugin/plugin.json', import.meta.url), 'utf8'));
  const names = new Set([...SHORT_SKILLS.map((k) => k.name), panel.name]);
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const texts = [...readdirSync(src).map((f) => join(src, f)), fileURLToPath(new URL('../bin/ppc.mjs', import.meta.url))].filter((f) => f.endsWith('.mjs'));
  for (const file of texts) for (const [, name] of readFileSync(file, 'utf8').matchAll(/(?<!\w)\/(pp-[a-z]+)\b(?!\.yml)/g)) assert.ok(names.has(name), `${file} names /${name}, which no short command installs`);
});

test('/pp-check carries the prompt audit as one more part, chosen only by its word', () => {
  const check = SHORT_SKILLS.find((s) => s.name === 'pp-check');
  assert.deepEqual(check.parts.map((p) => p.word), ['clarify', 'analyze', 'converge', 'prompt-audit']);
  assert.match(check.parts.at(-1).when, /^only when the person asks/);
});
