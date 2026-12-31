import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

// The commands a person sees in the `/` menu. Spec Kit installs each extension command as a skill named after its id
// (`speckit.sddpp-cycle.build` becomes `/speckit-sddpp-cycle-build`), which is long and says little. The owner chose
// (2026-11-12) short names in the style of Spec Kit's own (`/speckit-specify`, `-plan`, `-implement`): `ppc init` writes these
// skills from the same command files, so there is one source, and removes the long ones.

const CYCLE = 'sdd-pp/extension/sddpp-cycle/commands';
const ARCHITECT = 'architect-pp/extension/commands';
const part = (dir, name, extension, word, when) => ({ file: `${dir}/${name}.md`, command: `speckit-${extension}-${name}`, word, when });

export const SHORT_SKILLS = [
  {
    name: 'pp-design',
    effort: 'high',
    description: "DESIGN: turn The Architect's blueprint into the checked design (.architect/), design the interface with the person (ui), or carry out the additions the person cut",
    parts: [
      part(ARCHITECT, 'handoff', 'architect-pp', 'handoff', 'there is no `.architect/blueprint.yaml` yet: turn the blueprint into the design'),
      part(ARCHITECT, 'apply-cuts', 'architect-pp', 'cuts', 'additions in `.architect/additions.yaml` are decided `cut` and not yet `applied`: remove them from the design'),
      part(ARCHITECT, 'ui', 'architect-pp', 'ui', 'the design has a `frontend` component and no `.architect/ui.md` or screens without an approved mockup, or the person asks to design or change the interface: interview them and draw the mockups'),
    ],
  },
  { name: 'pp-standards', parts: [part(CYCLE, 'standards', 'sddpp-cycle', 'standards')] },
  { name: 'pp-tools', parts: [part(CYCLE, 'tools', 'sddpp-cycle', 'tools')] },
  { name: 'pp-practices', parts: [part(CYCLE, 'practices', 'sddpp-cycle', 'practices')] },
  { name: 'pp-experience', parts: [part(CYCLE, 'experience', 'sddpp-cycle', 'experience')] },
  { name: 'pp-plan', effort: 'high', parts: [part(CYCLE, 'slices', 'sddpp-cycle', 'slices')] },
  {
    name: 'pp-build',
    description: 'BUILD: write the tests and the code of the slice in progress (light cycle); on request, the prompts of a task',
    parts: [
      part(CYCLE, 'build', 'sddpp-cycle', 'build', 'a slice is in progress in the build phase (the usual case)'),
      part(CYCLE, 'prompts', 'sddpp-cycle', 'prompts', 'only when the person asks for the prompts of a task'),
    ],
  },
  {
    name: 'pp-check',
    description: "CHECK: review before or after building (what is unclear, what contradicts, whether the code did only what the slice promised), or audit the project's own instructions to Claude",
    parts: [
      part(CYCLE, 'clarify', 'sddpp-cycle', 'clarify', 'before building: what in a planned slice or the design is vague enough to guess (the default when no slice has code yet)'),
      part(CYCLE, 'analyze', 'sddpp-cycle', 'analyze', 'read-only, any time: contradictions and vague criteria across the design and the slices'),
      part(CYCLE, 'converge', 'sddpp-cycle', 'converge', 'read-only, after building and before the audit: did the code do only what the slice promised (the default when the slice in progress has code)'),
      part(CYCLE, 'prompt-audit', 'sddpp-cycle', 'prompt-audit', "only when the person asks, or after Claude Code moved to a new model: check the project's own CLAUDE.md, skills and agents for patterns written for older models"),
    ],
  },
  { name: 'pp-audit', parts: [part(CYCLE, 'audit', 'sddpp-cycle', 'audit')] },
  { name: 'pp-pr', parts: [part(CYCLE, 'pull-request', 'sddpp-cycle', 'pull-request')] },
  { name: 'pp-release', parts: [part(CYCLE, 'release', 'sddpp-cycle', 'release')] },
  { name: 'pp-incidents', parts: [part(CYCLE, 'incidents', 'sddpp-cycle', 'incidents')] },
  { name: 'pp-maturity', parts: [part(CYCLE, 'maturity', 'sddpp-cycle', 'maturity')] },
  { name: 'pp-change', effort: 'high', parts: [part(ARCHITECT, 'apply-change', 'architect-pp', 'change')] },
  { name: 'pp-red', parts: [part(CYCLE, 'red', 'sddpp-cycle', 'red')] },
  { name: 'pp-green', parts: [part(CYCLE, 'green', 'sddpp-cycle', 'green')] },
  { name: 'pp-refactor', parts: [part(CYCLE, 'refactor', 'sddpp-cycle', 'refactor')] },
];

/** pp-suite's own commands (`/pp`, `/pp-*`) and Spec Kit's: not the person's skills, so a list of what they have leaves them out. */
export const isOwnSkill = (name) => name === 'pp' || SHORT_SKILLS.some((k) => k.name === name) || String(name).startsWith('speckit-');

// Commands that only hooks run (Spec Kit's event dispatcher finds them in extension.yml, not in .claude/skills): no short
// name, and their long skills are removed too, since a person never types them.
export const HOOKS = ['speckit-sddpp-guard-pre-tool', 'speckit-sddpp-guard-record-answer', 'speckit-sddpp-cycle-session-start'];

const EXTENSION_FILES = ['architect-pp/extension/extension.yml', 'sdd-pp/extension/sddpp-guard/extension.yml', 'sdd-pp/extension/sddpp-cycle/extension.yml'];

/** The names Spec Kit gives the skills of our extensions (`speckit.sddpp-cycle.build` → `speckit-sddpp-cycle-build`). */
export function longSkillNames(suite) {
  return EXTENSION_FILES.flatMap((file) => parseYaml(readFileSync(join(suite, file), 'utf8')).provides.commands.map((c) => c.name.replaceAll('.', '-')));
}

const split = (text) => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  return match ? { meta: parseYaml(match[1]), body: text.slice(match[0].length) } : { meta: {}, body: text };
};

/** Each short skill: its name and the full text of its SKILL.md. */
export function shortSkills(suite) {
  return SHORT_SKILLS.map((spec) => {
    const sources = spec.parts.map((p) => ({ ...p, ...split(readFileSync(join(suite, p.file), 'utf8')) }));
    const description = spec.description ?? sources[0].meta.description;
    const head = ['---', `name: ${spec.name}`, `description: ${JSON.stringify(description)}`];
    // `effort` applies when the model invokes the skill (Claude Code 2.1.295); `model` does not, so it is never written
    if (spec.effort) head.push(`effort: ${spec.effort}`);
    if (sources.length > 1) head.push(`argument-hint: ${JSON.stringify(`[${sources.map((p) => p.word).join(' | ')}]`)}`);
    head.push('---', '');
    if (sources.length === 1) return { name: spec.name, content: `${head.join('\n')}${sources[0].body.replace(/^\n+/, '')}` };
    const which = [
      '## Which part',
      '',
      `This command does one of ${sources.length} things. If the user input starts with one of these words, do that part; otherwise choose by`,
      'the state of the project (`ppc status`, `ppc next`). Do only one part.',
      '',
      ...sources.map((p) => `- \`${p.word}\`: ${p.when}.`),
      '',
    ];
    const parts = sources.map((p) => `# Part \`${p.word}\`: ${p.meta.description}\n\n${p.body.replace(/^\n+/, '').trimEnd()}\n`);
    return { name: spec.name, content: `${head.join('\n')}${which.join('\n')}\n${parts.join('\n')}` };
  });
}

// ── what is installed in a project, against what this pp-suite writes ───────────────────────────────────────────────
// `ppc` runs from the checkout and the skills are a copy made at the last `ppc init --apply --update`, so a skill added since is named by
// `ppc next` and absent from the project (found in the first real project: "Next: /pp-experience" with no such skill, twice).

const SUITE = fileURLToPath(new URL('../../..', import.meta.url));
export const PP_SKILL_SOURCE = 'sdd-pp/skills/pp/SKILL.md';

/**
 * The commands of pp-suite that a skill of the same name in the person's own folder takes the place of: Claude Code runs the personal one, in
 * every project, without saying so.
 */
export function shadowedSkills(env = process.env) {
  const own = env.CLAUDE_CONFIG_DIR || (env.HOME && join(env.HOME, '.claude'));
  if (!own) return [];
  return ['pp', ...SHORT_SKILLS.map((k) => k.name)].filter((name) => existsSync(join(own, 'skills', name, 'SKILL.md')));
}

/** Which of `/pp` and the short commands are missing from the project or differ from what this pp-suite writes; `installed` is false when `/pp` is not there. */
export function skillDrift(root, suite = SUITE, env = process.env) {
  const target = (name) => join(root, '.claude/skills', name, 'SKILL.md');
  if (!existsSync(target('pp'))) return { installed: false, missing: [], differs: [], shadowed: [] };
  const wanted = [{ name: 'pp', content: readFileSync(join(suite, PP_SKILL_SOURCE), 'utf8') }, ...shortSkills(suite)];
  const missing = wanted.filter((k) => !existsSync(target(k.name))).map((k) => k.name);
  const differs = wanted.filter((k) => existsSync(target(k.name)) && readFileSync(target(k.name), 'utf8') !== k.content).map((k) => k.name);
  return { installed: true, missing, differs, shadowed: shadowedSkills(env) };
}

/** The commands a next step names: what the agent runs, what waits for a person, and the design changes. */
export const skillCommands = (next) => [...(next.actions ?? []), ...(next.waiting ?? []), ...(next.changes ?? [])].map((a) => a.command).filter(Boolean);

/**
 * One line when the project cannot run what `ppc` names: a `/pp-…` command in `commands` that is not installed, and, with `all` (the start
 * of a session), any command that is missing or differs. Empty where pp-suite is not installed (`ppc init` says that) or all is current.
 */
export function skillsWarning(root, commands = [], { all = false, suite = SUITE, env = process.env } = {}) {
  const drift = skillDrift(root, suite, env);
  if (!drift.installed) return '';
  const named = new Set(commands.map((c) => /^\/(pp(?:-[a-z]+)?)(\s|$)/.exec(c)?.[1]).filter(Boolean));
  const used = drift.missing.filter((name) => named.has(name));
  const list = (names) => names.map((n) => `/${n}`).join(', ');
  const parts = [];
  if (used.length) parts.push(`${list(used)} ${used.length === 1 ? 'is' : 'are'} named by the next step but ${used.length === 1 ? 'is' : 'are'} not installed in this project (.claude/skills/${used[0]}/SKILL.md is missing), so that step cannot run here. Run \`ppc init --apply --update\` and commit what it writes as its own chore commit (\`ppc finish\` refuses uncommitted files).`);
  if (all && (drift.missing.length || drift.differs.length)) {
    const what = [drift.missing.length && `missing: ${list(drift.missing)}`, drift.differs.length && `different: ${list(drift.differs)}`].filter(Boolean).join('; ');
    parts.push(`the installed commands do not match this pp-suite (${what}): an update was not applied here, or they were edited by hand. \`ppc init\` shows it and \`ppc init --apply --update\` refreshes them.`);
  }
  if (all && drift.shadowed.length) {
    parts.push(`your own ${list(drift.shadowed)} (${drift.shadowed.length === 1 ? 'a skill' : 'skills'} in your personal Claude Code folder) ${drift.shadowed.length === 1 ? 'runs' : 'run'} instead of pp-suite's, so what this pp-suite says there is not followed. To change how the work is done, use \`/pp-practices\` and remove or rename the personal skill.`);
  }
  return parts.length ? `pp-suite WARNING: ${parts.join(' Also: ')}` : '';
}
