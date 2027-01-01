import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { checkoutOf } from './checkout.mjs';
import { longSkillNames, shadowedSkills, shortSkills, isOwnSkill, PP_SKILL_SOURCE } from './skills.mjs';
import { readInventory, bareName } from './inventory.mjs';
import { KEEP_REFS } from './standards.mjs';

// Sets a project up for pp-suite. It reports first and changes nothing; `apply` runs only the project-level steps
// that are missing. Installing Spec Kit itself (a global tool, third-party code) is left to the person: the exact
// command is printed. All outside effects (running commands, probing the machine) are passed in, so this module is
// tested without installing anything.

export class InstallError extends Error {}
import { codeChanged, copyDir, copyReady, PIN_FILE, readPin } from './pin.mjs';
import { SCANNERS_CI, SECURITY_FILE, missingScans, scannerInCi, scannerWorkflow, securityWorkflow } from './cisecurity.mjs';
import { askRules, infraFiles, withAskRules } from './destructive.mjs';
import { PRE_PUSH } from './scan.mjs';
import { TOOLS, testsInCi, testsWorkflow } from './citests.mjs';
import { mutationFile, mutationInCi, mutationWorkflow } from './cimutation.mjs';
import { toolsNeeded } from './mutationsetup.mjs';
import { readPace } from './pace.mjs';
import { installFromLocks } from './parallel.mjs';
import { mainBranch } from './worktrees.mjs';
const fail = (message) => {
  throw new InstallError(message);
};

export const readPins = (suite) => JSON.parse(readFileSync(join(suite, 'install/versions.json'), 'utf8'));

/** Compares dotted versions number by number ("2.1.95" is older than "2.1.314"); a suffix such as "-beta" is ignored. */
export function compareVersions(a, b) {
  const parts = (v) => String(v).split(/[^\d.]/)[0].split('.').map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

// Where each extension lives in this repository. Architect.PP comes first: it is the first step of a project.
const EXTENSIONS = [
  { id: 'architect-pp', dir: 'architect-pp/extension' },
  { id: 'sddpp-guard', dir: 'sdd-pp/extension/sddpp-guard' },
  { id: 'sddpp-cycle', dir: 'sdd-pp/extension/sddpp-cycle' },
];
// Skills of Spec Kit that this flow does not use: the design already exists and the slices come from it
// (`/pp-plan`), tasks are built by `/pp-build` and checked by `ppc`, and the project rules are
// generated into CLAUDE.md. Left in place they compete with our skills for the agent's attention. They are removed
// from the project, not from Spec Kit; the change shows in git.
export const DROPPED_SKILLS = ['speckit-specify', 'speckit-plan', 'speckit-tasks', 'speckit-implement', 'speckit-clarify', 'speckit-analyze', 'speckit-checklist', 'speckit-constitution', 'speckit-converge', 'speckit-taskstoissues'];
const OLD_PRESET = 'sddpp-slices';
// The captures of the real app are looked at on the machine that took them; the text beside them (a summary) stays in git.
const CAPTURES = ['png', 'jpg', 'jpeg', 'webp'].map((ext) => `.sddpp/ui-checks/**/*.${ext}`);
const CACHES = '.specify/**/__pycache__/';
const CAPTURES_MARK = '# pp-suite: captures of the real app, kept on the machine that took them';
export const CAPTURES_BLOCK = `${CAPTURES_MARK} (to keep them in git, take out the lines below and leave this one)
${CAPTURES.join('\n')}
`;

const COLLAPSE_MARK = '# pp-suite: files a tool wrote, collapsed in pull requests';
export const COLLAPSE_BLOCK = `${COLLAPSE_MARK} (edit freely: ppc init writes this block once)
${['.specify/**', '.claude/skills/pp/**', '.claude/skills/pp-*/**', '.sddpp/map/**', '.sddpp/prompts/**'].map((p) => `${p} linguist-generated gitlab-generated`).join('\n')}
.specify/extensions/sddpp-guard/** -linguist-generated -gitlab-generated
`;

export const GUARD_SCRIPT = '.specify/extensions/sddpp-guard/scripts/python/guard.py';
export const HOOK_NAME = 'speckit.sddpp-guard.pre-tool';
const SESSION_SCRIPT = '.specify/extensions/sddpp-cycle/scripts/python/session.py';
const SESSION_HOOK_NAME = 'speckit.sddpp-cycle.session-start';
// The recorder of the question-panel answers: without it, no answer lets an approval through (the guard then asks or blocks as before).
// Claude Code's PreCompact hook: its output becomes the instructions of the compaction summary (docs/how-it-works.md). Spec Kit's
// events have no compaction (its list is fixed, v1.5.0 included), so init writes this entry itself, without Spec Kit's
// `__speckit_event__` tag: Spec Kit's merge removes and re-adds only the entries it tagged, so this one survives it.
export const COMPACT_SCRIPT = '.specify/extensions/sddpp-cycle/scripts/python/precompact.py';
export const COMPACT_HOOK_COMMAND = `python3 "\${CLAUDE_PROJECT_DIR}/${COMPACT_SCRIPT}"`;

function readSettings(text) {
  if (!String(text ?? '').trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return fail('.claude/settings.json is not valid JSON; fix it by hand first, since writing it would lose what it holds');
  }
}

/** The settings with the compaction hook added once; everything else as it was. Refuses text that is not JSON. */
export function withCompactHook(text) {
  const data = readSettings(text);
  const has = (data.hooks?.PreCompact ?? []).some((entry) => (entry.hooks ?? []).some((h) => h.command === COMPACT_HOOK_COMMAND));
  if (has) return text;
  const hooks = { ...(data.hooks ?? {}) };
  hooks.PreCompact = [...(hooks.PreCompact ?? []), { hooks: [{ type: 'command', command: COMPACT_HOOK_COMMAND, timeout: 30 }] }];
  return `${JSON.stringify({ ...data, hooks }, null, 2)}\n`;
}

const NO_ATTRIBUTION = { commit: '', pr: '', sessionUrl: false };
/**
 * The settings with no line about Claude in the project's commits and pull requests: Claude Code signs each one, and links its session,
 * unless `attribution` says otherwise. What the project chose stays.
 */
export function withoutAttribution(text) {
  const data = readSettings(text);
  if (Object.keys(NO_ATTRIBUTION).every((key) => data.attribution?.[key] !== undefined)) return text;
  return `${JSON.stringify({ ...data, attribution: { ...NO_ATTRIBUTION, ...data.attribution } }, null, 2)}\n`;
}

const VENV_PYTHON = /^\.venv\/(bin\/python|Scripts\/python\.exe)(?= .* speckit\.sddpp-)/;

/**
 * The settings with pp-suite's hooks run by the machine's Python. Spec Kit writes `.venv/bin/python` when the project has one, a relative path to
 * a folder git does not copy: in a new worktree, or in a session that moved to a subfolder, the hook cannot start, and Claude Code goes on
 * with the call as if there were no guard. The scripts need the standard library only. Each command is changed in place, as text.
 */
export function withPortableHooks(text) {
  if (!String(text ?? '').trim()) return text;
  try {
    JSON.parse(text);
  } catch {
    fail('.claude/settings.json is not valid JSON; fix it by hand first, since the hooks in it cannot be read');
  }
  return text.replace(/"(?:[^"\\]|\\.)*"/g, (string) => `"${string.slice(1).replace(VENV_PYTHON, (_, exe) => (exe.startsWith('bin') ? 'python3' : 'python'))}`);
}

const ANSWER_SCRIPTS =['.specify/extensions/sddpp-guard/scripts/python/record_answer.py', '.specify/extensions/sddpp-guard/scripts/python/ledger.py'];
const ANSWER_HOOK_NAME = 'speckit.sddpp-guard.record-answer';
// `/pp`: the one command a person types. It is not a Spec Kit command, so it is written into the project directly.
const PP_SKILL_TARGET = '.claude/skills/pp/SKILL.md';
const PANEL_SOURCE = 'sdd-pp/mods/pp-settings';
const PANEL_TARGET = '.claude/skills/pp-settings';
export const PANEL_FILES = ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/register.tsx', 'hooks/logic.mjs', 'hooks/logic.d.mts', 'types/index.d.ts'];

const manifestVersion = (suite, file, key) => String(parseYaml(readFileSync(join(suite, file), 'utf8'))[key].version);
const shimText = (suite) => `#!/bin/sh\nexec node "${join(suite, 'tools/ppc/bin/ppc.mjs')}" "$@"\n`;
/** Files of `source` that are missing from `installed` or differ there. Extra files in `installed` are Spec Kit's own. */
function differing(source, installed, base = '') {
  return readdirSync(join(source, base), { withFileTypes: true }).flatMap((entry) => {
    const rel = join(base, entry.name);
    if (entry.name === '__pycache__') return []; // compiled by running the tests; not part of what is installed
    if (entry.isDirectory()) return differing(source, installed, rel);
    const there = join(installed, rel);
    return !existsSync(there) || !readFileSync(there).equals(readFileSync(join(source, rel))) ? [rel] : [];
  });
}

/** The `__pycache__` folders anywhere under `dir`: made by running the hooks or their tests, never part of what is installed. */
function pythonCaches(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (!entry.isDirectory()) return [];
    return entry.name === '__pycache__' ? [join(dir, entry.name)] : pythonCaches(join(dir, entry.name));
  });
}

const versionOf = (out) => /(\d+(?:\.\d+)+\S*)/.exec(out ?? '')?.[1];

/** Reads the current state of the machine and the project, and the steps that would fix what is missing. */
export function plan(root, env, { shim = false, allowUntested = false, update = false } = {}) {
  const { suite, probe, nodeVersion, pathDirs = [], home = '', specify = 'specify' } = env;
  const pins = readPins(suite);
  const checks = [];
  const blocked = [];
  const add = (check, { blocks = false } = {}) => {
    checks.push(check);
    if (blocks && check.status !== 'ok') blocked.push({ id: check.id, why: `${check.label}: ${check.status}${check.found ? ` (${check.found})` : ''}` });
  };

  // ── what draws and captures the interface: information for /pp-design ui, never a block and never installed here ──
  const bins = [...new Set(Object.values(pins.capture.tools).flat().flatMap((tool) => tool.bin))];
  const capture = bins.filter((b) => pathDirs.some((d) => existsSync(join(d, b))));
  add({ id: 'capture-tool', label: 'Interface capture tool (optional)', status: 'info', found: capture.length ? capture.join(', ') : 'none; /pp-design ui approves the HTML mockup and offers three tools for the kind of project' });
  // ── what the person already has: names only, never written to the project (see src/inventory.mjs and docs/tools.md) ──
  const inventory = readInventory({ home, root });
  const have = new Set(inventory.skills.map((s) => bareName(s.name)));
  const design = pins.capture.design_skills.filter((s) => have.has(s));
  add({ id: 'design-skills', label: 'Design skills (optional)', status: 'info', found: design.length ? design.join(', ') : "none; /pp-design ui uses pp-suite's own design guide" });
  const named = (label, items) => `${label} ${items.length}${items.length ? ` (${items.slice(0, 10).map((i) => i.name).join(', ')}${items.length > 10 ? `, +${items.length - 10} more` : ''})` : ''}`;
  // pp-suite's own commands (`/pp`, `/pp-*`) and Spec Kit's are not "yours": listed, they would fill the ten names this line shows.
  const yours = inventory.skills.filter((k) => !isOwnSkill(k.name));
  const summary = [named('skills', yours), named('plugins', inventory.plugins), named('MCP', inventory.mcp), ...inventory.problems].join(' · ');
  add({ id: 'tools-inventory', label: 'Skills, plugins and MCP servers you have (information only)', status: 'info', found: summary });

  // ── the machine ──
  const major = Number(String(nodeVersion).split('.')[0]);
  add({ id: 'node', label: 'Node.js', status: major >= pins.node.min ? 'ok' : 'differs', found: nodeVersion, wanted: `>= ${pins.node.min} (tested ${pins.node.tested})` }, { blocks: true });
  const git = probe('git', ['--version']);
  add({ id: 'git', label: 'git', status: git?.status === 0 ? 'ok' : 'missing', found: versionOf(git?.stdout) }, { blocks: true });
  const repo = probe('git', ['rev-parse', '--git-dir'], { cwd: root });
  add({ id: 'git-repo', label: 'the project is a git repository', status: repo?.status === 0 ? 'ok' : 'missing', fix: 'git init' }, { blocks: true });
  const python = probe('python3', ['--version']);
  add({ id: 'python', label: 'Python 3 (for the guard)', status: python?.status === 0 ? 'ok' : 'missing', found: versionOf(python?.stdout), wanted: `${pins.python.tested} is the tested version` }, { blocks: true });

  const spec = probe(specify, ['--version']);
  const specVersion = spec?.status === 0 ? versionOf(spec.stdout) : undefined;
  const specStatus = !specVersion ? 'missing' : specVersion === pins.speckit.version ? 'ok' : 'differs';
  const installCommand = `uv tool install specify-cli --from git+${pins.speckit.repository}.git@${pins.speckit.commit}`;
  checks.push({ id: 'specify', label: 'Spec Kit (specify)', status: specStatus, found: specVersion, wanted: `${pins.speckit.version} (commit ${pins.speckit.commit.slice(0, 7)})`, fix: installCommand });
  if (specStatus === 'missing' || (specStatus === 'differs' && !allowUntested)) blocked.push({ id: 'specify', why: `Spec Kit (specify) ${specStatus === 'missing' ? 'is not installed' : `is ${specVersion}, not ${pins.speckit.version}`}` });

  const claude = probe('claude', ['--version']);
  const claudeVersion = versionOf(claude?.stdout);
  // Informs only. Below the version a feature needs, it names what will not work, so "differs" is not read as harmless.
  const missingFeatures = claudeVersion ? Object.values(pins.claude_code.min_for ?? {}).filter((f) => compareVersions(claudeVersion, f.version) < 0) : [];
  add({
    id: 'claude', label: 'Claude Code', status: !claudeVersion ? 'missing' : claudeVersion === pins.claude_code.tested ? 'ok' : 'differs', found: claudeVersion, wanted: `${pins.claude_code.tested} is the tested version`,
    ...(missingFeatures.length ? { fix: `update Claude Code; this version lacks ${missingFeatures.map((f) => `${f.what} (from ${f.version})`).join('; ')}` } : {}),
  });

  // ── ppc itself ──
  const depsOk = existsSync(join(suite, 'tools/ppc/node_modules/ajv'));
  add({ id: 'ppc-deps', label: 'ppc dependencies installed', status: depsOk ? 'ok' : 'missing' });
  const onPath = pathDirs.map((d) => join(d, 'ppc')).find((f) => existsSync(f));
  const ours = onPath ? readFileSync(onPath, 'utf8').includes(join(suite, 'tools/ppc/bin/ppc.mjs')) : false;
  add({ id: 'ppc-on-path', label: 'ppc on the PATH (the agent commands call it)', status: !onPath ? 'missing' : ours ? 'ok' : 'differs', found: onPath, fix: 'ppc init --apply --shim' });

  // ── the project ──
  const hasSpecify = existsSync(join(root, '.specify'));
  add({ id: 'specify-project', label: 'Spec Kit initialized in the project', status: hasSpecify ? 'ok' : 'missing' });
  const listed = (kind) => {
    if (!hasSpecify || specStatus === 'missing') return [];
    const out = probe(specify, [kind, 'list', '--json'], { cwd: root });
    try {
      return out?.status === 0 ? JSON.parse(out.stdout) : [];
    } catch {
      return [];
    }
  };
  const staleExtensions = new Set();
  const piece = (kind, id, version, sourceDir) => {
    const found = listed(kind).find((x) => x.id === id);
    let status = !found ? 'missing' : found.version === version ? 'ok' : 'differs';
    let shown = found?.version;
    let fix;
    // A version can stay the same while the files change: compare the installed copy with this repository's.
    const copy = join(root, '.specify', kind === 'extension' ? 'extensions' : 'presets', id);
    if (status === 'ok' && existsSync(copy)) {
      const stale = differing(join(suite, sourceDir), copy);
      if (stale.length) {
        status = 'differs';
        shown = `${found.version}, but ${stale.slice(0, 3).join(', ')}${stale.length > 3 ? ` and ${stale.length - 3} more` : ''} differ from this repository`;
        fix = `specify ${kind} remove ${id}, then ppc init --apply (check the generated skills afterwards: docs/spike-findings.md, point 5)`;
      }
    }
    // With --update a stale piece is removed and added again, so it is not a blocker.
    if (update && status === 'differs') staleExtensions.add(id);
    add({ id: `${kind}-${id}`, label: `${kind} ${id}`, status, found: shown, wanted: version, fix }, { blocks: status === 'differs' && !update });
    return status === 'ok';
  };
  const extensionOk = Object.fromEntries(EXTENSIONS.map(({ id, dir }) => [id, piece('extension', id, manifestVersion(suite, `${dir}/extension.yml`, 'extension'), dir)]));
  // The preset this repository used to ship is gone (the slices skill replaced it). If it is still installed, say so.
  if (listed('preset').some((x) => x.id === OLD_PRESET)) add({ id: `preset-${OLD_PRESET}`, label: `preset ${OLD_PRESET} (no longer part of pp-suite)`, status: 'differs', found: 'still installed', fix: `specify preset remove ${OLD_PRESET}` });
  add({ id: 'guard-script', label: 'the guard script is present (without it the guard fails open)', status: existsSync(join(root, GUARD_SCRIPT)) ? 'ok' : 'missing' });
  let hook = false;
  try {
    hook = readFileSync(join(root, '.claude/settings.json'), 'utf8').includes(HOOK_NAME);
  } catch {
    // no settings file: no hook
  }
  add({ id: 'guard-hook', label: 'the guard is registered as a Claude Code hook', status: hook ? 'ok' : 'missing' });
  let sessionHook = false;
  try {
    sessionHook = readFileSync(join(root, '.claude/settings.json'), 'utf8').includes(SESSION_HOOK_NAME);
  } catch {
    // no settings file: no hook
  }
  add({ id: 'session-hook', label: 'the session-start hook is registered (shows whose turn it is when a session begins)', status: sessionHook && existsSync(join(root, SESSION_SCRIPT)) ? 'ok' : 'missing', fix: 'ppc init --apply --update' });

  let answerHook = false;
  try {
    answerHook = readFileSync(join(root, '.claude/settings.json'), 'utf8').includes(ANSWER_HOOK_NAME);
  } catch {
    // no settings file: no hook
  }
  add({ id: 'answer-hook', label: "the question-panel answer recorder is registered (a person's choice in the panel is what lets an approval through)", status: answerHook && ANSWER_SCRIPTS.every((f) => existsSync(join(root, f))) ? 'ok' : 'missing', fix: 'ppc init --apply --update' });
  const settingsPath = join(root, '.claude/settings.json');
  const settingsText = existsSync(settingsPath) ? readFileSync(settingsPath, 'utf8') : '';
  const compactHook = settingsText.includes(COMPACT_HOOK_COMMAND.replaceAll('"', '\\"')) || settingsText.includes(COMPACT_HOOK_COMMAND);
  add({ id: 'compact-hook', label: 'the compaction hook is registered (tells a compaction summary to keep the slice in progress)', status: compactHook && existsSync(join(root, COMPACT_SCRIPT)) ? 'ok' : 'missing', fix: 'ppc init --apply --update' });

  let signed = true;
  try {
    signed = withoutAttribution(settingsText) !== settingsText;
  } catch {
    // not JSON: the step that writes it says so
  }
  add({ id: 'no-attribution', label: 'commits and pull requests are not signed by Claude (attribution in .claude/settings.json)', status: signed ? 'missing' : 'ok', fix: 'ppc init --apply' });

  let venvHooks = false;
  try {
    venvHooks = withPortableHooks(settingsText) !== settingsText;
  } catch {
    // not JSON: the step that writes it says so
  }
  add({ id: 'hook-python', label: 'the hooks run with the machine\'s Python, so the guard also works in a new worktree and from a subfolder', status: venvHooks ? 'differs' : 'ok', ...(venvHooks ? { found: "the project's .venv, which is not there: the guard does not start, and nothing says so", fix: 'ppc init --apply' } : {}) });

  const ppSource = readFileSync(join(suite, PP_SKILL_SOURCE), 'utf8');
  const ppTarget = join(root, PP_SKILL_TARGET);
  const ppThere = existsSync(ppTarget);
  const ppStatus = !ppThere ? 'missing' : readFileSync(ppTarget, 'utf8') === ppSource ? 'ok' : 'differs';
  add({ id: 'pp-skill', label: 'the /pp skill is installed (the one command a person types)', status: ppStatus, fix: ppStatus === 'differs' ? 'ppc init --apply --update' : 'ppc init --apply' });
  // the settings panel, a mod of Claude Code in several files: any of them edited here is rewritten only with --update, as for /pp
  const panel = PANEL_FILES.map((file) => ({ file, target: join(root, PANEL_TARGET, file), content: readFileSync(join(suite, PANEL_SOURCE, file), 'utf8') }));
  const panelEach = panel.map((f) => (!existsSync(f.target) ? 'missing' : readFileSync(f.target, 'utf8') === f.content ? 'ok' : 'differs'));
  const panelStatus = panelEach.includes('missing') ? 'missing' : panelEach.includes('differs') ? 'differs' : 'ok';
  add({ id: 'settings-panel', label: 'the settings panel is installed (/pp-settings)', status: panelStatus, fix: panelStatus === 'differs' ? 'ppc init --apply --update' : 'ppc init --apply' });
  // The short commands (/pp-build, /pp-audit, ...): written from the extension command files; a person may edit them, so a file
  // that differs is rewritten only with --update, as for /pp.
  const shorts = shortSkills(suite);
  const shortTarget = (name) => join(root, '.claude/skills', name, 'SKILL.md');
  const shortStatus = shorts.map((sk) => (!existsSync(shortTarget(sk.name)) ? 'missing' : readFileSync(shortTarget(sk.name), 'utf8') === sk.content ? 'ok' : 'differs'));
  const shortsStatus = shortStatus.includes('missing') ? 'missing' : shortStatus.includes('differs') ? 'differs' : 'ok';
  add({ id: 'short-skills', label: `the short commands are installed (${shorts.map((sk) => `/${sk.name}`).join(', ')})`, status: shortsStatus, fix: shortsStatus === 'differs' ? 'ppc init --apply --update' : 'ppc init --apply' });
  // Claude Code runs a personal skill before the project's of the same name: the installed one is right and never runs
  const shadowed = home ? shadowedSkills({ HOME: home }) : [];
  if (shadowed.length) add({ id: 'shadowed-skills', label: 'Your personal skills that run instead of pp-suite\'s', status: 'info', found: `${shadowed.map((n) => `/${n}`).join(', ')}; to change how the work is done use /pp-practices, and remove or rename the personal skill` });
  // Spec Kit writes a long-named skill for every extension command each time an extension is added: while one is still to be
  // added, removing them is still to do, so that it runs after.
  const extensionsPending = EXTENSIONS.some(({ id }) => !extensionOk[id] || staleExtensions.has(id));

  // ── the steps that would fix what is missing ──
  const steps = [
    { id: 'npm-ci', title: 'Install the dependencies of ppc', command: ['npm', 'ci'], cwd: join(suite, 'tools/ppc'), done: depsOk },
    { id: 'specify-init', title: 'Initialize Spec Kit for Claude Code', command: [specify, 'init', '--here', '--force', '--non-interactive', '--integration', 'claude'], cwd: root, done: hasSpecify },
    ...EXTENSIONS.flatMap(({ id, dir }) => [
      ...(staleExtensions.has(id) ? [{ id: `extension-${id}-remove`, title: `Remove the out-of-date ${id} extension`, command: [specify, 'extension', 'remove', id, '--force'], cwd: root, done: false }] : []),
      { id: `extension-${id}`, title: `Install the ${id} extension`, command: [specify, 'extension', 'add', join(suite, dir), '--dev'], cwd: root, done: extensionOk[id] },
    ]),
    // Spec Kit copies the extension's folder as it is on this machine, compiled caches included. Looked for when it runs, not when planned.
    {
      id: 'python-caches',
      title: 'Remove the compiled Python caches that were copied with the extensions',
      prune: EXTENSIONS.map(({ id }) => join(root, '.specify/extensions', id)),
      done: !extensionsPending && !EXTENSIONS.some(({ id }) => pythonCaches(join(root, '.specify/extensions', id)).length),
    },
    ...DROPPED_SKILLS.map((name) => ({ id: `drop-${name}`, title: `Remove the ${name} skill, which this flow does not use`, remove: join(root, '.claude/skills', name), done: hasSpecify && !existsSync(join(root, '.claude/skills', name)) })),
    ...longSkillNames(suite).map((name) => ({ id: `drop-long-${name}`, title: `Remove the long-named skill ${name}: a short command replaces it, or a hook runs it from extension.yml`, remove: join(root, '.claude/skills', name), done: !extensionsPending && !existsSync(join(root, '.claude/skills', name)) })),
    // missing: written; different: left alone unless --update, since a person may have edited it
    { id: 'pp-skill', title: 'Install the /pp skill', target: ppTarget, content: ppSource, mode: 0o644, done: ppStatus === 'ok' || (ppStatus === 'differs' && !update) },
    ...panel.map((f, i) => ({ id: `panel-${f.file}`, title: `Install the settings panel: ${f.file}`, target: f.target, content: f.content, mode: 0o644, done: panelEach[i] === 'ok' || (panelEach[i] === 'differs' && !update) })),
    ...shorts.map((sk, i) => ({ id: `short-${sk.name}`, title: `Install /${sk.name}`, target: shortTarget(sk.name), content: sk.content, mode: 0o644, done: shortStatus[i] === 'ok' || (shortStatus[i] === 'differs' && !update) })),
    // merged when it runs, not when planned: the extension steps above write Spec Kit's hooks into the same file
    { id: 'compact-hook', title: 'Register the compaction hook in .claude/settings.json (Spec Kit cannot: it has no compaction event)', target: settingsPath, merge: withCompactHook, mode: 0o644, done: compactHook },
    { id: 'no-attribution', title: 'Leave Claude out of the commits and pull requests, in .claude/settings.json (Claude Code signs them otherwise)', target: settingsPath, merge: withoutAttribution, mode: 0o644, done: !signed },
    // Spec Kit writes the .venv path in the extension steps, when the project has one
    { id: 'hook-python', title: "Run pp-suite's hooks with the machine's Python, not the project's .venv", target: settingsPath, merge: withPortableHooks, mode: 0o644, done: !venvHooks && !(extensionsPending && existsSync(join(root, '.venv'))) },
  ];
  // `.sddpp/uses.jsonl` names the skills and MCP servers that were used (docs/tools.md); a server's name can say something about its owner
  // and the repository may be public, so it stays out of git. Written as a diff the person reviews, like everything `init` does.
  const gitignore = join(root, '.gitignore');
  const ignoreText = existsSync(gitignore) ? readFileSync(gitignore, 'utf8') : '';
  const ignored = ignoreText.split(/\r?\n/).some((l) => ['.sddpp/uses.jsonl', '/.sddpp/uses.jsonl'].includes(l.trim()));
  const withUses = ignored ? ignoreText : `${ignoreText}${ignoreText && !ignoreText.endsWith('\n') ? '\n' : ''}.sddpp/uses.jsonl\n`;
  steps.push({ id: 'ignore-uses', title: 'Keep the record of which tools were used (.sddpp/uses.jsonl) out of git: it names the MCP servers a person uses', target: gitignore, content: withUses, mode: 0o644, done: ignored });
  // `.sddpp/answers.jsonl` holds each panel question, the option chosen and the Claude Code session id. The guard reads it on this machine
  // only, for 30 minutes, so nothing needs it in git; the first real project had it there for 100 commits. Ignoring a file git already
  // tracks does nothing, so the step says how to stop tracking it (the file stays on disk) and is not done until that happened.
  const ANSWERS = '.sddpp/answers.jsonl';
  const answersIgnored = withUses.split(/\r?\n/).some((l) => [ANSWERS, `/${ANSWERS}`].includes(l.trim()));
  const withAnswers = answersIgnored ? withUses : `${withUses}${withUses && !withUses.endsWith('\n') ? '\n' : ''}${ANSWERS}\n`;
  const answersTracked = probe('git', ['ls-files', '--error-unmatch', ANSWERS], { cwd: root })?.status === 0;
  steps.push({
    id: 'ignore-answers',
    title: `Keep the panel answers (${ANSWERS}) out of git: they hold each question, the option chosen and the session id${answersTracked ? `. It is already in git: also run git rm --cached ${ANSWERS} and commit (the file stays on disk; the history keeps what was committed)` : ''}`,
    ...(answersTracked ? { note: `${ANSWERS} is already in git, and ignoring it does not stop that: run git rm --cached ${ANSWERS} and commit (the file stays on disk; the history keeps what was committed)` } : {}),
    target: gitignore,
    content: withAnswers,
    mode: 0o644,
    done: answersIgnored && !answersTracked,
  });
  // Written once, like the block below: a project that wants its captures in git takes the lines out. In the first real project they were 193 of
  // the 212 MB in git, and nothing reads them from there: `ppc finish` looks for them on disk.
  const capturesSaid = withAnswers.split(/\r?\n/).some((l) => l.startsWith(CAPTURES_MARK) || l.trim() === CAPTURES[0]);
  const capturesOut = withAnswers.split(/\r?\n/).some((l) => l.trim() === CAPTURES[0]) || !capturesSaid;
  const inGit = CAPTURES.map((c) => c.replace('**/', '')); // a pathspec's `*` crosses folders
  if (capturesOut && probe('git', ['ls-files', '--', ...inGit], { cwd: root })?.stdout?.trim()) {
    add({ id: 'captures-in-git', label: 'Captures of the real app already in git, which ignoring them does not change', status: 'info', found: `to take them out: git rm -r --cached --quiet --ignore-unmatch -- ${inGit.map((c) => `'${c}'`).join(' ')} and commit. They stay on this disk, but going back to an older commit and returning deletes them: copy the folder first` });
  }
  const withCaptures = capturesSaid ? withAnswers : `${withAnswers}${withAnswers && !withAnswers.endsWith('\n') ? '\n' : ''}${CAPTURES_BLOCK}`;
  steps.push({
    id: 'ignore-captures',
    title: 'Keep the captures of the real app (.sddpp/ui-checks/) out of git: they are for looking at on this machine, and they weigh more than the code',
    target: gitignore,
    content: withCaptures,
    mode: 0o644,
    done: capturesSaid,
  });
  // Python leaves one beside each script a hook runs. Git shows them as changes, so a slice's folder is never clean (docs/parallel-plan.md, PAR-30).
  const cachesIgnored = withCaptures.split(/\r?\n/).some((l) => [CACHES, `/${CACHES}`, '__pycache__/', '__pycache__', '**/__pycache__/'].includes(l.trim()));
  steps.push({
    id: 'ignore-caches',
    title: `Keep the caches that the hooks leave (${CACHES}) out of git`,
    target: gitignore,
    content: cachesIgnored ? withCaptures : `${withCaptures}${withCaptures && !withCaptures.endsWith('\n') ? '\n' : ''}${CACHES}\n`,
    mode: 0o644,
    done: cachesIgnored,
  });
  // What pp-suite copies or generates is collapsed in a pull request, on GitHub and GitLab, so the review shows the code and the decisions.
  // The guard stays open: a change to it is one to read. Written once: a person may edit the block, and it does not come back.
  const attributes = join(root, '.gitattributes');
  const attributesText = existsSync(attributes) ? readFileSync(attributes, 'utf8') : '';
  const collapsed = attributesText.includes(COLLAPSE_MARK);
  steps.push({
    id: 'collapse-generated',
    title: 'Collapse in pull requests the files pp-suite copies or generates (.gitattributes); slices, debt, the design and the guard stay open',
    target: attributes,
    content: collapsed ? attributesText : `${attributesText}${attributesText && !attributesText.endsWith('\n') ? '\n' : ''}${COLLAPSE_BLOCK}`,
    mode: 0o644,
    done: collapsed,
  });
  // ── the CI workflow, when the CI standard is github or gitlab (docs/standards.md): written once, never overwritten ──
  const ci = ciOf(root);
  let ciRef;
  if (ci) {
    const { target } = ci;
    const ref = probe('git', ['rev-parse', 'HEAD'], { cwd: suite });
    const origin = probe('git', ['remote', 'get-url', 'origin'], { cwd: suite });
    const repository = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\s*$/.exec(origin?.stdout ?? '')?.[1];
    if (ref?.status === 0 && repository) ciRef = { repository, ref: ref.stdout.trim() };
    if (existsSync(target)) {
      steps.push({ id: 'ci-workflow', title: `The CI workflow ${ci.path} exists; it is never overwritten`, note: ci.gate, target, content: '', mode: 0o644, done: true });
      if (!ci.runsPpc(readFileSync(target, 'utf8'))) add({ id: 'ci-workflow', label: `the CI workflow runs ppc (the CI standard is ${ci.host})`, status: 'missing', found: `${ci.path} is the project's own and does not run ppc check-git`, fix: `add a job to ${ci.path} by hand: it runs ppc validate ${ci.project} and ppc check-git ${ci.project} on every push, with the whole git history` });
    } else if (ref?.status === 0 && repository) {
      const sha = ref.stdout.trim();
      steps.push({ id: 'ci-workflow', title: `Write the CI workflow ${ci.path} (the CI standard is ${ci.host}), with pp-suite at ${sha.slice(0, 7)} of ${repository}: that commit must be on GitHub for the workflow to fetch it`, note: ci.gate, target, content: ci.write({ repository, ref: sha, folder: ci.folder, node: String(pins.node.tested).split('.')[0] }), mode: 0o644, done: false });
    } else {
      add({ id: 'ci-workflow', label: `the CI workflow (the CI standard is ${ci.host})`, status: 'missing', found: 'this pp-suite is not a clone of a GitHub repository, so there is no commit a workflow could fetch', fix: `write ${ci.path} by hand: it runs ppc validate ${ci.project} and ppc check-git ${ci.project} on every push` });
    }
  }
  const tests = ci && testsInCi(root, ci.host);
  if (tests?.state === 'there') steps.push({ id: 'ci-tests', title: `The CI runs the project's tests (${tests.path}); it is never overwritten`, target: join(root, tests.path), content: '', mode: 0o644, done: true });
  if (tests?.state === 'missing') steps.push({ id: 'ci-tests', title: `Write the CI workflow ${tests.path}, which runs the project's tests on every push: ${[tests.install, tests.test].filter(Boolean).join(' && ')}`, target: tests.target, content: testsWorkflow({ ...tests, node: String(pins.node.tested).split('.')[0] }), mode: 0o644, done: false });
  if (tests?.state === 'by-hand') add({ id: 'ci-tests', label: 'the CI runs the project\'s tests', status: 'missing', found: `${tests.path} runs none`, fix: tests.fix });
  if (ci) {
    const scans = missingScans(ci.top, ci.host);
    const named = scans.map((s) => ({ secrets: 'secrets', dependencies: 'dependencies with a known vulnerability' })[s]).join(' and for ');
    if (!scans.length) steps.push({ id: 'ci-security', title: 'The CI looks for secrets and vulnerable dependencies', target: ci.top, content: '', mode: 0o644, done: true });
    else if (ci.host === 'gitlab') add({ id: 'ci-security', label: `the CI looks for ${named}`, status: 'missing', found: '.gitlab-ci.yml does not', fix: `add to .gitlab-ci.yml, in a job that has ppc and the whole history: ${scans.map((s) => ({ secrets: 'gitleaks, and ppc secrets --since "$CI_COMMIT_BEFORE_SHA" --main "origin/$CI_DEFAULT_BRANCH"', dependencies: 'osv-scanner, and ppc dependencies' })[s]).join('; ')}` });
    else if (ciRef) {
      steps.push({ id: 'ci-security', title: `Write the CI workflow ${SECURITY_FILE}, which looks for ${named} on every push${scans.includes('dependencies') ? ', and each week: it sends the names and versions of the packages to api.osv.dev' : ''}`, target: join(ci.top, SECURITY_FILE), content: securityWorkflow({ scanners: pins.scanners, scans, setup: ppcSteps({ ...ciRef, folder: ci.folder, node: String(pins.node.tested).split('.')[0] }) }), mode: 0o644, done: false });
    }
  }
  for (const id of ci ? scannersWanted(root, ci.top) : []) {
    const { path, what, run } = SCANNERS_CI[id];
    const why = id === 'semgrep' ? 'a person turned it on; its rules come from semgrep.dev, and the code is not sent' : 'the code is not sent';
    if (scannerInCi(ci.top, ci.host, id)) steps.push({ id: `ci-${id}`, title: `The CI looks for ${what}`, target: ci.top, content: '', mode: 0o644, done: true });
    else if (ci.host === 'gitlab') add({ id: `ci-${id}`, label: `the CI looks for ${what}, with ${id}`, status: 'missing', found: '.gitlab-ci.yml does not', fix: `add to .gitlab-ci.yml, in a job that may fail, has ppc and keeps ${id}.sarif as an artifact: ${run}, and ppc findings --from ${id}.sarif --since "$CI_COMMIT_BEFORE_SHA" --main "origin/$CI_DEFAULT_BRANCH"` });
    else if (ciRef) steps.push({ id: `ci-${id}`, title: `Write the CI workflow ${path}, which looks for ${what} on every push with ${id}. It only warns (${why})`, target: join(ci.top, path), content: scannerWorkflow(id, { scanners: pins.scanners, setup: ppcSteps({ ...ciRef, folder: ci.folder, node: String(pins.node.tested).split('.')[0] }) }), mode: 0o644, done: false });
  }
  if (ci && adoptedChoice(root, 'mutation') === 'close-ci') {
    const path = mutationFile(ci.folder);
    if (mutationInCi(ci.top, ci.host)) steps.push({ id: 'ci-mutation', title: 'The CI repeats mutation testing when a high-risk slice closes', target: ci.top, content: '', mode: 0o644, done: true });
    else if (ci.host === 'gitlab') add({ id: 'ci-mutation', label: 'the CI repeats mutation testing when a high-risk slice closes', status: 'missing', found: '.gitlab-ci.yml does not', fix: 'add to .gitlab-ci.yml, in a job that may fail, has ppc, the whole history and what the tests need: ppc mutation --closed --since "$CI_COMMIT_BEFORE_SHA" --main "origin/$CI_DEFAULT_BRANCH"' });
    else if (ciRef) {
      const { install: chosen, test } = readPace(root);
      const install = chosen === false ? null : chosen ?? installFromLocks(root);
      const node = String(pins.node.tested).split('.')[0];
      const byRequest = adoptedChoice(root, 'git') === 'branch-per-slice-pr';
      steps.push({ id: 'ci-mutation', title: `Write the CI workflow ${path}, which repeats mutation testing on a clean machine when a high-risk slice closes`, target: join(ci.top, path), content: mutationWorkflow({ setup: ppcSteps({ ...ciRef, folder: ci.folder, node }), install, tools: [...TOOLS.filter(([needs]) => needs.test(`${install ?? ''} ${test ?? ''}`)).map(([, c]) => c), ...mutationTools(root)], folder: ci.folder, byRequest, main: mainBranch(root) ?? 'main' }), mode: 0o644, done: false });
    }
  }
  const push = prePush(root);
  if (push?.state === 'by-hand') add({ id: 'secrets-hook', label: 'a push looks for secrets first', status: 'missing', found: `${push.path} is the project's own`, fix: `add this line to ${push.path}: ppc secrets --pre-push "$1"` });
  else if (push) steps.push({ id: 'secrets-hook', title: 'Look for secrets before each push from this machine, with Gitleaks (a git hook, which git does not share: each clone runs ppc init)', target: push.path, content: PRE_PUSH, mode: 0o755, done: push.state === 'there' });
  if (push) {
    const version = probe('gitleaks', ['version'])?.stdout?.trim();
    add({ id: 'gitleaks', label: 'gitleaks looks for secrets before a push', status: version ? 'ok' : 'info', found: version || `nothing: without it a push only warns. To install it: ${pins.scanners.gitleaks.home}` });
  }
  const destroy = askRules(root);
  const toAsk = (text) => withAskRules(text, destroy);
  if (Object.keys(destroy).length) steps.push({ id: 'ask-destroy', title: `Have Claude Code ask before a command that destroys (${Object.keys(destroy).join(', ')}), in .claude/settings.json. It does not see inside a script`, target: settingsPath, merge: toAsk, mode: 0o644, done: unchanged(toAsk, settingsText) });
  const pinned = pinPlan(root, { suite, probe, home, update });
  if (pinned.check) add(pinned.check);
  if (pinned.blocked) blocked.push(pinned.blocked);
  if (shim) {
    const dir = pathDirs.find((d) => d === join(home, '.local/bin'));
    const status = checks.find((c) => c.id === 'ppc-on-path').status;
    if (status === 'differs') blocked.push({ id: 'ppc-shim', why: `another program called ppc is already on the PATH (${onPath}); it will not be overwritten` });
    else if (!dir && status === 'missing') blocked.push({ id: 'ppc-shim', why: '~/.local/bin is not on the PATH, so a shim there would not be found' });
    steps.push({ id: 'ppc-shim', title: 'Write the ppc shim', target: join(dir ?? join(home, '.local/bin'), 'ppc'), content: shimText(suite), done: status === 'ok' });
  }
  steps.push(...pinned.steps); // last: the project names a version only once everything that goes with it is in place
  return { checks, steps, blocked };
}

/** The steps that make this machine's copy of one commit of pp-suite, or none when it is there. */
function copySteps(suite, home, commit) {
  if (copyReady(home, commit)) return [];
  const dir = copyDir(home, commit);
  return [
    ...(existsSync(dir) ? [{ id: 'pin-clear', title: 'Remove a copy of ppc that was left half made', remove: dir, done: false }] : []),
    { id: 'pin-clone', title: `Copy pp-suite at ${commit.slice(0, 7)} for the projects that use it`, command: ['git', 'clone', '--quiet', suite, dir], done: false },
    { id: 'pin-checkout', title: 'Put the copy at that commit', command: ['git', '-C', dir, 'checkout', '--quiet', '--detach', commit], done: false },
    { id: 'pin-dependencies', title: 'Install the dependencies of the copy', command: ['npm', 'ci'], cwd: join(dir, 'tools/ppc'), done: false },
  ];
}

/** Why the copy of a commit cannot be made from this pp-suite, or ''. */
const cannotCopy = (suite, probe, commit) =>
  probe('git', ['cat-file', '-e', `${commit}^{commit}`], { cwd: suite })?.status === 0 ? '' : `this pp-suite does not have commit ${commit.slice(0, 7)}: run git -C ${suite} fetch`;

/**
 * The version of ppc the project runs (src/pin.mjs). A project with none gets the commit of this pp-suite, one that has it keeps it until
 * `--update`. pp-suite with uncommitted code is refused where it would be named: no commit is that code.
 */
function pinPlan(root, { suite, probe, home, update }) {
  if (!home) return { steps: [] };
  const head = probe('git', ['rev-parse', 'HEAD'], { cwd: suite });
  const current = head?.status === 0 ? head.stdout.trim() : null;
  const pin = readPin(root);
  const label = 'the project names the version of ppc it runs (.sddpp/ppc-version)';
  const moves = pin === null || update;
  if (moves && !current) return { steps: [], check: { id: 'ppc-version', label, status: 'info', found: 'not pinned: this pp-suite is not a git repository, so the project runs whatever it holds' } };
  if (pin === undefined && !update) return { steps: [], check: { id: 'ppc-version', label, status: 'differs', found: 'the file does not hold one commit', fix: 'ppc init --apply --update' } };
  const wanted = moves ? current : pin;
  const copied = copyReady(home, wanted);
  const behind = pin && current && pin !== current ? `; this pp-suite is at ${current.slice(0, 7)}, and --update moves the project to it` : '';
  const check = {
    id: 'ppc-version', label,
    status: pin === null ? 'missing' : pin === undefined ? 'differs' : copyReady(home, pin) ? 'ok' : 'missing',
    ...(pin ? { found: `${pin.slice(0, 7)}${copyReady(home, pin) ? '' : ', with no copy on this machine'}${behind}` } : {}),
    fix: pin && !copyReady(home, pin) ? 'ppc init --copy' : 'ppc init --apply',
  };
  if (moves && codeChanged(suite, probe)) return { steps: [], check, blocked: { id: 'ppc-version', why: `${suite} has uncommitted changes, so no commit names the code this would install: commit or stash them first` } };
  const why = copied ? '' : cannotCopy(suite, probe, wanted);
  if (why) return { steps: [], check, blocked: { id: 'ppc-version', why } };
  return {
    check,
    steps: [
      ...copySteps(suite, home, wanted),
      { id: 'pin-file', title: `Pin the project to pp-suite ${wanted.slice(0, 7)}: a later change there reaches it only with ppc init --update`, target: join(root, PIN_FILE), content: `${wanted}\n`, mode: 0o644, done: pin === wanted },
    ],
  };
}

/** `ppc init --copy`: makes this machine's copy of the version a project names (a new machine, or a deleted copy). The project is not touched. */
export function makeCopy(root, { suite, home, probe }, { run }) {
  const pin = readPin(root);
  if (pin === null) fail(`the project is not pinned (no ${PIN_FILE}), so it needs no copy; ppc init --apply pins it`);
  if (pin === undefined) fail(`${PIN_FILE} does not hold one commit of pp-suite; ppc init --apply --update writes it again`);
  const steps = copySteps(suite, home, pin);
  if (!steps.length) return `the copy is already there: ${copyDir(home, pin)}`;
  const why = cannotCopy(suite, probe, pin);
  if (why) fail(why);
  for (const step of steps) runStep(step, run);
  return `made ${copyDir(home, pin)}`;
}

/** The first steps of a GitHub job that runs `ppc`: the project with its whole history, and pp-suite in `.pp-suite` at the commit the project uses. */
function ppcSteps({ repository, ref, node, folder }) {
  const [, , pin] = inCi(folder);
  return `      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - name: Read which commit of pp-suite this project uses
        id: pin
        run: ${yamlLine(`echo "ref=$(grep -m1 -xE '[0-9a-f]{40}' ${pin} || echo ${ref})" >> "$GITHUB_OUTPUT"`, folder)}
      - uses: actions/checkout@v7
        with:
          repository: ${repository}
          ref: \${{ steps.pin.outputs.ref }}
          path: .pp-suite
      - uses: actions/setup-node@v7
        with:
          node-version: ${node}
      - name: Install ppc
        working-directory: .pp-suite/tools/ppc
        run: npm ci
`;
}

/**
 * The GitHub Actions workflow `ppc init` writes when the CI standard is `github` (layer 7): it checks out the project with its whole
 * history, since check-git reads every commit, and pp-suite at the commit `ppc init` ran from, then runs the two checks a slice
 * must pass. Written once; it is the project's file after that. `folder` is the project's in its repository, '' at the top.
 */
export function ciWorkflow({ repository, ref, node, folder = '' }) {
  const [job, project] = inCi(folder);
  return `name: ${job}

# Written by ppc init (pp-suite) because the CI standard is github. It is the project's file now: edit it freely,
# ppc init never overwrites it. It runs the pp-suite commit named in .sddpp/ppc-version, which ppc init --update moves forward.
on:
  push:
  pull_request:

permissions:
  contents: read

jobs:
  ${job}:
    runs-on: ubuntu-24.04
    steps:
${ppcSteps({ repository, ref, node, folder })}      - name: The design and the plan follow the contract
        run: ${yamlLine(`node .pp-suite/tools/ppc/bin/ppc.mjs validate ${project}`, folder)}
      - name: Fetch the commits kept for slices that were squashed (none, unless the project squashes)
        run: git fetch --quiet origin '+${KEEP_REFS}/*:${KEEP_REFS}/*'
      - name: The audits match git history
        run: ${yamlLine(`node .pp-suite/tools/ppc/bin/ppc.mjs check-git ${project}`, folder)}
`;
}

/** The same two checks as a GitLab CI pipeline, when the CI standard is `gitlab`. Tested as text; not run on GitLab yet. */
export function gitlabPipeline({ repository, ref, node, folder = '' }) {
  const [job, project, pin] = inCi(folder);
  return `# Written by ppc init (pp-suite) because the CI standard is gitlab. It is the project's file now: edit it freely,
# ppc init never overwrites it. It runs the pp-suite commit named in .sddpp/ppc-version, which ppc init --update moves forward.
${job}:
  image: node:${node}
  variables:
    GIT_DEPTH: "0" # check-git reads every commit
  script:
    - rm -rf .pp-suite
    - git clone --quiet https://github.com/${repository}.git .pp-suite
    - ${yamlLine(`git -C .pp-suite checkout --quiet "$(grep -m1 -xE '[0-9a-f]{40}' ${pin} || echo ${ref})"`, folder)}
    - npm ci --prefix .pp-suite/tools/ppc
    - ${yamlLine(`node .pp-suite/tools/ppc/bin/ppc.mjs validate ${project}`, folder)}
    - git fetch --quiet origin '+${KEEP_REFS}/*:${KEEP_REFS}/*' # the commits of slices that were squashed
    - ${yamlLine(`node .pp-suite/tools/ppc/bin/ppc.mjs check-git ${project}`, folder)}
`;
}

/** A word for the shell: as it is when nothing in it is special. */
const word = (text) => (/^[\w./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);
/** A command in the YAML of a CI file. A folder may hold what YAML reads as its own (`: `, ` #`), so then the line is quoted. */
const yamlLine = (command, folder) => (word(folder) === folder || !folder ? command : JSON.stringify(command));
/** The name of the job, the project and its pin, as the commands of a CI file name them: those run at the top of the repository. */
const jobName = (folder) => (folder ? `pp-${folder.replace(/[^\w-]+/g, '-')}` : 'pp');
const inCi = (folder) => [jobName(folder), folder ? word(folder) : '.', word(folder ? `${folder}/.sddpp/ppc-version` : '.sddpp/ppc-version')];

const unchanged = (merge, text) => {
  try {
    return merge(text) === text;
  } catch {
    return false; // not JSON: writing it says so
  }
};

/** Where git looks for the pre-push hook of this clone: { path, state: 'missing' | 'there' | 'by-hand' }, or null outside git. */
function prePush(root) {
  const { top } = checkoutOf(root) ?? {};
  const found = top && spawnSync('git', ['rev-parse', '--git-path', 'hooks/pre-push'], { cwd: top, encoding: 'utf8' });
  if (found?.status !== 0) return null;
  const path = resolve(top, found.stdout.trim());
  const configured = spawnSync('git', ['config', 'core.hooksPath'], { cwd: top, encoding: 'utf8' }).stdout.trim();
  // Husky points git to a folder of its own, whose hooks run the one of the same name in the folder above
  const places = configured ? [path, join(path, '../../pre-push')] : [path];
  if (places.some((f) => existsSync(f) && /\bppc secrets\b/.test(readFileSync(f, 'utf8')))) return { path, state: 'there' };
  if (configured) return { path: /(^|\/)_\/?$/.test(configured) ? join(configured, '../pre-push') : join(configured, 'pre-push'), state: 'by-hand' };
  return { path, state: existsSync(path) ? 'by-hand' : 'missing' };
}

/** Per CI host: the file `ppc init` writes, whether a file there runs ppc, and how a merge is made to wait for it (a person's setting). */
const CI_FILES = {
  github: {
    host: 'github', path: (job) => `.github/workflows/${job}.yml`, write: ciWorkflow, runsPpc: (text, folder) => !folder || text.includes(folder), // the name is ours
    gate: (job) => `the workflow reports, it does not block a merge: in the GitHub settings of the repository, add a branch ruleset for the default branch that requires the status check ${job}`,
  },
  gitlab: {
    host: 'gitlab', path: () => '.gitlab-ci.yml', write: gitlabPipeline, runsPpc: (text, folder) => /check-git/.test(text) && text.includes(folder),
    gate: () => 'the pipeline reports, it does not block a merge: in the GitLab settings of the project, under Merge requests, turn on "Pipelines must succeed"',
  },
};

/**
 * The CI file of a project whose standard names one of those hosts, or null. The hosts read it only at the top of the repository, so a
 * project that is a folder of it has its file there, with the folder in its name: two projects can each have theirs.
 */
function ciOf(root) {
  const ci = CI_FILES[adoptedChoice(root, 'ci')];
  if (!ci) return null;
  const { top, inside: folder } = checkoutOf(root) ?? { top: root, inside: '' };
  const [job, project] = inCi(folder);
  const file = ci.path(job);
  return { ...ci, top, folder, project, gate: ci.gate(job), target: join(top, file), path: folder ? `${file} at the top of the repository` : file, runsPpc: (text) => ci.runsPpc(text, folder),
    unread: folder && existsSync(join(root, ci.path('pp'))) ? ` ${ci.path('pp')} in the project's own folder is not read by ${ci.host}: take it out.` : '' };
}

/**
 * The CI standard names a host `ppc init` writes a workflow for, and the project has none that runs ppc, so `ppc validate` and
 * `ppc check-git` do not run on push (docs/enforcement.md, R8). `ppc init --apply` writes it once; a standard decided after the install
 * leaves it unwritten. Empty otherwise.
 */
export function ciWarning(root) {
  const ci = ciOf(root);
  if (!ci) return '';
  const file = ci.target;
  if (!existsSync(file)) return `pp-suite WARNING: the CI standard is ${ci.host}, but ${ci.path} is missing, so ppc validate and ppc check-git do not run on push. Run \`ppc init --apply --update\`, which writes it once, and commit it as its own chore commit.${ci.unread}`;
  const text = readFileSync(file, 'utf8');
  if (!ci.runsPpc(text)) return `pp-suite WARNING: the CI standard is ${ci.host}, but ${ci.path} does not run ppc check-git, and ppc init never overwrites it. Add a job that runs \`ppc validate ${ci.project}\` and \`ppc check-git ${ci.project}\` with the whole git history.`;
  if (adoptedChoice(root, 'git') === 'branch-per-slice-squash' && !text.includes(`${KEEP_REFS}/`)) return `pp-suite WARNING: slices are squashed, and ${ci.path} does not fetch the commits their audits name, so ppc check-git fails there (C01), and ppc init never overwrites it. Add this line before check-git: git fetch --quiet origin '+${KEEP_REFS}/*:${KEEP_REFS}/*'`;
  const tests = testsInCi(root, ci.host);
  if (tests?.state === 'missing') return `pp-suite WARNING: the project's tests do not run in its CI, so green there says nothing about them. Run \`ppc init --apply --update\`, which writes ${tests.path} once, and commit it as its own chore commit.`;
  if (tests?.state === 'by-hand') return `pp-suite WARNING: the project's tests do not run in its CI, so green there says nothing about them: ${tests.fix}.`;
  const scans = missingScans(ci.top, ci.host);
  if (scans.length) return `pp-suite WARNING: nothing in the CI looks for ${scans.map((s) => (s === 'secrets' ? s : 'vulnerable dependencies')).join(' or ')}${ci.host === 'github' ? `. Run \`ppc init --apply --update\`, which writes ${SECURITY_FILE} once, and commit it as its own chore commit.` : ': ppc init says the lines to add.'}`;
  if (adoptedChoice(root, 'mutation') === 'close-ci' && !mutationInCi(ci.top, ci.host)) return `pp-suite WARNING: a person chose to repeat mutation testing in the CI, and nothing there runs it. ${ci.host === 'github' ? `Run \`ppc init --apply --update\`, which writes ${mutationFile(ci.folder)} once, and commit it as its own chore commit.` : 'ppc init says the lines to add.'}`;
  const scanner = adopted(root, 'security')?.code_scanner;
  if (scanner && !scannerInCi(ci.top, ci.host, scanner)) return `pp-suite WARNING: a person turned ${scanner} on, and nothing in the CI runs it. ${ci.host === 'github' ? `Run \`ppc init --apply --update\`, which writes ${SCANNERS_CI[scanner].path} once, and commit it as its own chore commit.` : 'ppc init says the lines to add.'}`;
  return '';
}

/** The choice adopted for one standard in `.sddpp/standards.yaml`, or undefined (no file, not adopted, or not readable). */
const adoptedChoice = (root, id) => adopted(root, id)?.choice;
/** What puts the mutation tools in a clean machine, for those that do not come with the dependencies. A project with a command of its own says it itself. */
const mutationTools = (root) => (adopted(root, 'mutation')?.mutation_command ? [] : [...new Set(toolsNeeded(root).flatMap(({ tool }) => tool.ci?.() ?? []))]);
function adopted(root, id) {
  const file = join(root, '.sddpp/standards.yaml');
  if (!existsSync(file)) return undefined;
  try {
    return (parseYaml(readFileSync(file, 'utf8'))?.standards ?? []).find((e) => e?.id === id && e.decision === 'adopt');
  } catch {
    return undefined;
  }
}

/** The scanners this project's CI should run: Trivy for the infrastructure it reads, and Semgrep only where a person turned it on. */
function scannersWanted(root, top) {
  const { images, terraform, kubernetes } = infraFiles(top);
  return [images.length || terraform.length || kubernetes.length ? 'trivy' : '', adopted(root, 'security')?.code_scanner ?? ''].filter(Boolean);
}

function runStep(step, run) {
  if (step.remove) {
    rmSync(step.remove, { recursive: true, force: true });
  } else if (step.prune) {
    for (const folder of step.prune.flatMap(pythonCaches)) rmSync(folder, { recursive: true, force: true });
  } else if (step.target) {
    mkdirSync(join(step.target, '..'), { recursive: true });
    writeFileSync(step.target, step.merge ? step.merge(existsSync(step.target) ? readFileSync(step.target, 'utf8') : '') : step.content);
    chmodSync(step.target, step.mode ?? 0o755);
  } else {
    const result = run(step.command, step.cwd);
    if (result.status !== 0) fail(`step ${step.id} failed (${step.command.join(' ')}):\n${String(result.stderr ?? '').trim()}`);
  }
}

/**
 * Runs the steps that are not done, in order, and stops at the first failure. Refuses a blocked machine and a project
 * with uncommitted changes, so that everything the install does shows up as a reviewable diff.
 */
export function apply(root, env, { run, shim = false, allowUntested = false, update = false } = {}) {
  const before = plan(root, env, { shim, allowUntested, update });
  if (before.blocked.length) fail(`cannot continue:\n${before.blocked.map((b) => `  - ${b.why}`).join('\n')}`);
  const pending = before.steps.filter((s) => !s.done);
  if (pending.length) {
    const status = env.probe('git', ['status', '--porcelain'], { cwd: root });
    if (status?.stdout?.trim()) fail('the project has uncommitted changes; commit or stash them first, so the install can be reviewed as a diff');
  }
  const ran = [];
  for (const step of pending) {
    runStep(step, run);
    ran.push(step.id);
  }
  return { ran, plan: plan(root, env, { shim, allowUntested, update }) };
}

const MARK = { ok: 'ok     ', differs: 'DIFFERS', missing: 'MISSING', info: 'info   ' };

/** The report a person reads: what was found, what blocks, and the exact commands the steps would run. */
export function renderPlan(p, { applied = false } = {}) {
  const out = ['Checks:'];
  for (const c of p.checks) {
    const detail = [c.found && `found ${c.found}`, !['ok', 'info'].includes(c.status) && c.wanted && `wanted ${c.wanted}`].filter(Boolean).join(', ');
    out.push(`  ${MARK[c.status]}  ${c.label}${detail ? ` (${detail})` : ''}`);
    if (!['ok', 'info'].includes(c.status) && c.fix) out.push(`           fix: ${c.fix}`);
  }
  if (p.blocked.length) out.push('', 'Blocked:', ...p.blocked.map((b) => `  - ${b.why}`));
  const pending = p.steps.filter((s) => !s.done);
  out.push('', applied ? 'Steps still pending:' : 'Steps:');
  if (!pending.length) out.push('  none: the project is set up');
  for (const s of pending) {
    out.push(`  ${applied ? 'pending' : 'would run'}: ${s.remove ? `remove ${s.remove}` : s.prune ? `remove every __pycache__ under ${s.prune.join(', ')}` : s.target ? `write ${s.target}` : s.command.join(' ')}${s.cwd ? `   (in ${s.cwd})` : ''}`);
    if (s.note) out.push(`           note: ${s.note}`);
  }
  if (!applied && pending.length && !p.blocked.length) out.push('', 'Nothing was changed. `ppc init --apply` runs the steps above (`--shim` also writes ~/.local/bin/ppc).');
  return `${out.join('\n')}\n`;
}
