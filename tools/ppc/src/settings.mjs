// Every setting of a project in one place (`ppc settings`, docs/settings-plan.md). It keeps no copy: it reads the files that hold each
// setting today, and saves through the functions that own them, so a rule is written once. `/pp-settings` draws what this returns.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseDocument } from 'yaml';
import { AUTONOMY_FILE, cannotHere, choose, MOST, situation, textOf } from './autonomy.mjs';
import { fitsOf, readCatalog, signsIn } from './catalog.mjs';
import { applyChange, decideChange, openChange } from './changes.mjs';
import { ConstitutionError, CONSTITUTION_FILE, writeConstitution } from './constitution.mjs';
import { tryCommand } from './incidents.mjs';
import { addList, goodList, setOffer, setSmallDebt } from './delegate.mjs';
import { shareDescriptions } from './floorplan.mjs';
import { git } from './gitmeasure.mjs';
import { ciWarning } from './install.mjs';
import { readInventory } from './inventory.mjs';
import { decideStandard, setTools, inTurn, LifecycleError, reread, setPace } from './lifecycle.mjs';
import { loadProject } from './load.mjs';
import { MAP_SETTINGS, readMapSettings, recommendedDescriptions, writeMapSettings } from './mapflow.mjs';
import { ciHost } from './mutationchoice.mjs';
import { CHATS, commandProblem, PACE_FILE, paceFolder, readPace, SESSIONS, testFromPackage } from './pace.mjs';
import { installFromLocks } from './parallel.mjs';
import { modeOf, testPolicy } from './policy.mjs';
import { AREAS, placesOf, writePractice, writtenIn } from './practices.mjs';
import { PROFILES, PROFILE_STANDARDS, valuesOf } from './profiles.mjs';
import { recipesFor, toFill } from './recipes.mjs';
import { isOwnSkill } from './skills.mjs';
import { BY_ID, CUSTOM, mayBeNotNeeded, PRODUCTION_COMMANDS, productionProblem, projectFacts, recommend, splitCommands, TRIGGERS, triggerFired } from './standards.mjs';
import { MOST_TOOLS, ROLES, sameTool, toolFromFlags, toolsIn } from './tools.mjs';
import { validateModel } from './validate.mjs';
import { behindDesign } from './worktrees.mjs';

const fail = (message, code) => {
  throw Object.assign(new LifecycleError(message), code ? { code } : {});
};
const NOT_NEEDED = 'Not needed, decided in the settings panel';
const STANDARDS_FILE = '.sddpp/standards.yaml';
const TOOLS_FILE = '.sddpp/tools.yaml';
const BLUEPRINT = '.architect/blueprint.yaml';

/**
 * Where each setting is. Work is how the work moves. An area is a subject of it, in the order of a slice, and answers three questions: what it
 * must meet, how Claude does it, and what it uses. `kinds`: the design needs the area when it has one of these components.
 */
export const SECTIONS = [
  { id: 'work', title: 'Work' },
  { id: 'planning', title: 'Planning', area: true },
  { id: 'code', title: 'Code', area: true },
  { id: 'tests', title: 'Tests', area: true },
  { id: 'interface', title: 'Interface', area: true, kinds: ['frontend', 'backend', 'library'] },
  { id: 'data', title: 'Data', area: true, kinds: ['database'] },
  { id: 'security', title: 'Security', area: true, kinds: BY_ID.get('security').components },
  { id: 'review', title: 'Review', area: true },
  { id: 'git', title: 'Git & CI', area: true },
  { id: 'deploy', title: 'Deploy', area: true },
  { id: 'monitoring', title: 'Monitoring', area: true, kinds: BY_ID.get('observability').components },
];
const MEETS = 'What it must meet';
const DOES = 'How Claude does it';
const USES = 'What it uses';
const GROUPS = [MEETS, DOES, USES];

/** The instructions of each area of `practices.mjs`, in the words of the panel. */
const INSTRUCTIONS = {
  planning: { section: 'planning', title: 'Instructions', text: 'How slices are cut, ordered and described.', example: 'Every slice ends in something I can click.' },
  code: { section: 'code', title: 'Instructions', text: 'How the code is written.', example: 'Small functions. No new library without asking me.' },
  tests: { section: 'tests', title: 'Instructions', text: 'Which tests are written, in what style and order.', example: 'Integration tests first. Never mock the database.' },
  frontend: { section: 'interface', title: 'Instructions for screens', text: 'How screens are designed and built.', example: 'Use our component library. No gradients.' },
  data: { section: 'data', title: 'Instructions', text: 'How the database is designed, changed and read.', example: 'Every migration can be undone.' },
  security: { section: 'security', title: 'Instructions', text: 'How security is built and checked.', example: 'Validate every input with zod.' },
  review: { section: 'review', title: 'Instructions', text: 'What a review looks for.', example: 'Names in the code match the ones in the design.' },
  operations: { section: 'deploy', title: 'Instructions', text: 'How a version is deployed, what is looked at after and what is urgent.', example: 'Never deploy on a Friday.' },
  observability: { section: 'monitoring', title: 'Instructions for logs', text: 'How logs, metrics and errors are written.', example: 'JSON logs, with the id of the request.' },
  incidents: { section: 'monitoring', title: 'Instructions for errors', text: 'Which errors in service matter, and how soon.', example: 'Anything in the checkout is urgent.' },
};
const INSTRUCTIONS_MOST = 20000;
const ROLE_SECTION = { 'ui-design': 'interface', 'ui-capture': 'interface', 'security-review': 'security', 'db-inspect': 'data', 'lean-code': 'code', 'code-help': 'code', 'test-help': 'tests', 'review-help': 'review', 'plan-tracker': 'planning', 'git-host': 'git', cloud: 'deploy', monitoring: 'monitoring' };

/** The choices of the standards in the words of the panel: shorter than `choices` in standards.mjs, which is what the agent follows. `short`: how an area says it in its line. */
export const CHOICE_WORDS = {
  security: {
    basic: { label: 'Basic', text: 'No secrets in the repository, input is validated, and dependencies are checked.' },
    strict: { label: 'Strict', text: 'Basic, plus a threat model, permissions reviewed in every audit, and security tests.' },
  },
  observability: {
    errors: { label: 'Errors', short: 'Only errors are logged', text: 'Errors are logged with enough context to find their cause.' },
    'logs-metrics': { label: 'Logs and metrics', text: 'Structured logs, plus requests, failures and how long they take.' },
  },
  experience: {
    glance: { label: 'Glance', short: 'You look at each slice', text: 'You look at what each slice built when it closes.' },
    review: { label: 'Review', short: 'You look, and the whole is reviewed', text: 'Glance, plus a review of the whole when a capability is complete.' },
    external: { label: 'External', short: 'Somebody else tries it too', text: 'Review, plus a guide for somebody else to try it.' },
  },
  'code-review': {
    none: { label: 'None', short: 'No code review', text: 'No review runs when a slice closes. The tests are the check.' },
    light: { label: 'Light', short: 'Light code review', text: 'A quick review runs before a slice closes. What it finds becomes proposed debt.' },
    full: { label: 'Full', short: 'Full code review', text: 'Light, plus a clean-up pass. Costs more in each slice.' },
  },
  git: {
    trunk: { label: 'Main branch', text: 'Commits go straight to the main branch.' },
    'branch-per-slice': { label: 'Branch', text: 'Each slice has its branch and comes back with a merge commit.' },
    'branch-per-slice-pr': { label: 'Branch + PR', text: 'Each slice opens a pull request. You merge it.' },
    'branch-per-slice-squash': { label: 'Branch, squashed', text: 'Each slice has its branch and comes back as one commit.' },
  },
  ci: {
    local: { label: 'Local', text: 'The checks are run by hand.' },
    github: { label: 'GitHub', text: 'GitHub Actions runs the checks on every push.' },
    gitlab: { label: 'GitLab', text: 'A GitLab pipeline runs the checks on every push.' },
  },
  production: {
    platform: { label: 'The platform deploys', text: 'The hosting platform deploys when the main branch changes.' },
    'on-approval': { label: 'You deploy', text: 'Your own command deploys, only when you pick it.' },
  },
  mutation: {
    close: { label: 'At each close', text: 'Before a high-risk slice closes, small faults show what its tests miss.' },
    'close-ci': { label: 'At each close and in the CI', text: 'The same, and the CI repeats it on a clean machine.' },
  },
};
const TITLES = { git: 'Git' };
const UNDECIDED = { value: 'undecided', label: 'Not decided', text: 'Nobody has chosen yet.' };
const ON_OFF = (on, off) => [{ value: 'off', label: 'Off', text: off }, { value: 'on', label: 'On', text: on }];
const YES_NO = (yes, no) => [{ value: 'off', label: 'No', text: no }, { value: 'on', label: 'Yes', text: yes }];

const decidedOf = (item) => (item && item.decision !== 'pending' ? item : null);
/** What a standard may wait for, besides what mutation testing waits for; what has happened already is not offered. */
const WAITS = { git: ['git_remote', 'ci_config'], ci: ['git_remote', 'ci_config'] };
const WAITS_ELSE = ['backend_component', 'database_component', 'infra_component', 'git_remote'];
const sentence = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
/** One answer as one text: a choice, `custom:<the rule>`, `later:<what it waits for>`, `not_needed` or `undecided`. */
const standardValue = (a) => (!a ? 'undecided' : a.decision === 'adopt' ? (a.choice === CUSTOM ? `custom:${a.details ?? ''}` : a.choice) : a.decision === 'later' ? `later:${a.trigger}` : a.decision);

/** The words of one answer: a choice, not needed, or what it waits for. */
function answerWords(id, a) {
  if (!a) return UNDECIDED;
  const value = standardValue(a);
  if (a.decision === 'later') return { value, label: 'Later', text: `Asked again when ${TRIGGERS[a.trigger] ?? a.trigger}.` };
  if (a.decision === 'not_needed') return { value, label: 'Not needed', text: a.reason };
  return CHOICE_WORDS[id][value] ? { value, ...CHOICE_WORDS[id][value] } : { value, label: 'Your own rule', text: a.details ?? '' };
}

function standardRow(id, section, { list, recommended, bp, facts }) {
  const own = decidedOf(list.find((s) => s.id === id));
  const now = answerWords(id, own);
  const choices = Object.entries(CHOICE_WORDS[id]).map(([value, words]) => ({ value, ...words }));
  if (mayBeNotNeeded(id)) choices.push({ value: 'not_needed', label: 'Not needed', text: own?.decision === 'not_needed' ? own.reason : 'This project does not need it.' });
  const later = (WAITS[id] ?? WAITS_ELSE).filter((w) => !triggerFired(w, bp, facts) || own?.trigger === w).map((value) => ({ value, label: sentence(TRIGGERS[value]) }));
  if (later.length) choices.push({ value: 'later', label: 'Later', text: 'You are asked again when something happens.' });
  choices.push({ value: 'custom', label: 'Your own rule', text: 'Write what Claude has to follow.' });
  const r = recommended[id];
  const late = own?.decision === 'later' && triggerFired(own.trigger, bp, facts);
  const differs = (!own && !BY_ID.get(id).optional) || late || (own && own.choice === 'local' && id === 'ci' && r.choice !== 'local' && r.decision === 'adopt');
  return {
    id, section, group: MEETS, brief: id === 'ci' ? 'CI: ' : '', kind: 'choice', title: TITLES[id] ?? BY_ID.get(id).title, ...now,
    options: choices.some((c) => c.value === now.value.split(':')[0]) ? choices : [now, ...choices],
    ...(later.length ? { later } : {}),
    source: !own ? null : own.from_profile ? 'profile' : 'you',
    ...(differs && r.decision !== 'later' ? { suggested: { value: standardValue(r), label: answerWords(id, r).label, why: r.why } } : {}),
    ...(late ? { needs: `You left it for when ${TRIGGERS[own.trigger]}, and that has happened.` } : {}),
  };
}

function mutationRow({ list, model }) {
  const own = decidedOf(list.find((s) => s.id === 'mutation'));
  const no = { value: 'no', label: 'No', text: 'Optional. It puts small faults in high-risk slices to see if a test notices.' };
  const words = CHOICE_WORDS.mutation;
  const value = own?.decision === 'adopt' ? own.choice : own?.decision === 'later' ? 'later' : 'no';
  const options = [no, { value: 'close', ...words.close }, ...(ciHost(model) || value === 'close-ci' ? [{ value: 'close-ci', ...words['close-ci'] }] : []), { value: 'later', label: 'Later', text: 'You are asked again when another high-risk slice is planned.' }];
  return { id: 'mutation', section: 'tests', group: MEETS, kind: 'choice', title: 'Mutation testing', ...options.find((o) => o.value === value), options, source: own ? 'you' : null };
}

/** The scanner of the code runs in the CI, so it is offered with security adopted and a CI to run it in. */
function scannerRows({ list, model }) {
  const own = decidedOf(list.find((s) => s.id === 'security'));
  if (own?.decision !== 'adopt' || (!ciHost(model) && !own.code_scanner)) return [];
  const options = ON_OFF('The CI looks for known faults in your code with Semgrep, by fixed rules from semgrep.dev. Your code is not sent. What is new is shown to you, and nothing stops.', 'Your secrets and your dependencies are checked, and your own code is read only in the reviews.');
  return [pick({ id: 'code-scanner', section: 'security', group: MEETS, kind: 'choice', title: 'Semgrep in the CI', options, source: own.code_scanner ? 'you' : null }, own.code_scanner ? 'on' : 'off')];
}

const TYPES = { skill: 'Skill', plugin: 'Plugin', mcp: 'MCP server', cli: 'Terminal program' };
const ACCESS = { 'read-only': ' (read only)', 'read-write': ' (may change things)' };
const toolLabel = (t) => `${t.name}${ACCESS[t.access] ?? ''}`;
const toolsValue = (tools) => tools.map((t) => [t.kind, t.name, ...(t.access ? [t.access] : [])].join(':')).join(' + ') || 'none';
const toolsLabel = (tools) => tools.map(toolLabel).join(', ') || 'None';

/** What the panel offers for a role: every role, in its area. `asked`: pp-suite asks about it when the slices call for it. */
function toolRows(model) {
  const decided = new Map((model.tools?.data?.tools ?? []).filter(decidedOf).map((e) => [e.role, e]));
  return ROLES.map((r) => {
    const own = decided.get(r.id);
    const tools = toolsIn(own).map(({ kind, name, access, access_reason }) => ({ kind, name, ...(access ? { access } : {}), ...(access_reason ? { access_reason } : {}) }));
    const isAsked = r.asked !== false;
    const now = !own && isAsked ? { value: 'undecided', label: 'None yet' } : own?.decision === 'later' ? { value: 'later', label: 'Later' } : { value: toolsValue(tools), label: toolsLabel(tools) };
    const known = r.known ? { name: r.known.name, kind: r.known.kind, text: r.known.about ?? '', install: r.known.install } : null;
    return { id: `tool:${r.id}`, section: ROLE_SECTION[r.id], group: USES, kind: 'tool', title: r.title, ...now, text: `${sentence(r.for)}.`, tools, asked: isAsked, ...(known ? { known } : {}), source: own ? 'you' : null };
  });
}

/** The tools of this computer that a person can choose, each once, with the roles that it fits by what it says of itself. */
const toolsHere = (inventory) => [
  ...inventory.skills.filter((s) => !isOwnSkill(s.name)).map((s) => ({ kind: 'skill', name: s.name, type: TYPES.skill, text: s.about })),
  ...(inventory.builtIn ?? []).map((s) => ({ kind: 'skill', name: s.name, type: 'Built in', text: 'Comes with Claude Code.' })),
  ...inventory.plugins.map((p) => ({ kind: 'plugin', name: p.name, type: TYPES.plugin, text: p.about })),
  ...inventory.mcp.map((m) => ({ kind: 'mcp', name: m.name, type: TYPES.mcp, text: '' })),
  ...(inventory.cli ?? []).map((c) => ({ kind: 'cli', name: c.name, type: TYPES.cli, text: c.about })),
].filter((t, i, all) => all.findIndex((x) => sameTool(x, t)) === i).map((t) => ({ ...t, fits: fitsOf(t) }));

/** The plugins of the official catalog for what the project already uses, with the proof of it. */
function foundHere(root, home) {
  const catalog = readCatalog({ home });
  return catalog ? signsIn(root).flatMap(({ role, name, proof }) => catalog.filter((p) => p.name === name).map((plugin) => ({ role, proof, plugin }))) : [];
}

const DEPLOYED = ['platform', 'on-approval', 'custom'];
const field = (id, section, title, value, text, placeholder, more) => ({ id, section, group: MEETS, kind: 'text', title, value: value ?? '', label: value || 'Not set', text, placeholder, source: null, ...more });

/** How the project reaches people and what goes wrong there: the production standard, each of its commands in the area that it belongs to. */
function productionRows(root, at, found) {
  const own = decidedOf(at.list.find((s) => s.id === 'production'));
  const of = (flag) => own?.[PRODUCTION_COMMANDS.find((c) => c.flag === flag).field];
  const set = { production: DEPLOYED };
  const row = standardRow('production', 'deploy', at);
  const command = (flag, title, text, placeholder, more) => field(flag, 'deploy', title, of(flag), text, placeholder, { optional: true, when: set, ...more });
  const source = (flag, title, text) => field(flag, 'monitoring', title, of(flag), text, '', { group: USES, kind: 'source', optional: true, when: set, label: of(flag) ? sourceLabel(flag, of(flag)) : 'Not set', recipes: recipesFor(flag, found.map((f) => f.plugin.name)) });
  return [
    { ...row, ...(own ? {} : { label: 'Not set up', text: 'Optional. Only for a project that people use.' }) },
    command('deploy', 'Command that deploys', 'It runs only when you pick it. No keys here, since it goes in git: a script of yours can read them.', deployFromPackage(root), { optional: false, when: { production: ['on-approval'] } }),
    command('ready', 'Command that asks first', 'It says whether this version may be deployed, such as whether its CI passed.', 'sh scripts/ready.sh'),
    command('verify', 'Command that checks it', 'It runs after a deploy, and says whether the version answers.', 'curl -sf https://shop.example/health'),
    command('rollback', 'Command that goes back', 'It puts the previous version in service. It does not undo a change to the database.', 'sh scripts/rollback.sh'),
    source('errors', 'Where errors come from', 'A command that only reads, from the tool where you see them. /pp looks at it after a deploy and once a day.'),
    source('alerts', 'Where alerts come from', 'The same, for what warns you that something is slow or down.'),
    { id: 'sources-first', section: 'monitoring', group: USES, kind: 'area', area: 'deploy', title: 'Errors and alerts', value: '', label: 'Deploy comes first', text: 'First say in Deploy how the project reaches people.', when: { production: ['undecided', 'not_needed', 'later'] }, source: null },
  ];
}
function deployFromPackage(root) {
  try {
    return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts?.deploy ? 'npm run deploy' : 'sh scripts/deploy.sh';
  } catch {
    return 'sh scripts/deploy.sh';
  }
}
/** The names of the tools that the commands are of, when they are known, and else how many there are. */
function sourceLabel(of, text) {
  const commands = splitCommands(text);
  const start = (command) => command.replace(/<.*/, '').split(/\s+/).slice(0, 3).join(' ');
  const names = commands.map((c) => recipesFor(of).find((r) => splitCommands(r.command).some((x) => (x.startsWith('curl') ? c.includes(new URL(/https?:[^']+/.exec(x)[0].replace(/<[a-z]+>/g, 'x')).pathname.split('/').slice(-2).join('/')) : c.startsWith(start(x)))))?.name ?? null);
  return names.every(Boolean) ? [...new Set(names)].join(', ') : `${commands.length} command${commands.length === 1 ? '' : 's'}`;
}

/** What the experience and the mutation standards carry, which the chat asked about. */
function carriedRows({ list }) {
  const at = (id) => decidedOf(list.find((s) => s.id === id));
  const experience = { optional: true, when: { experience: ['glance', 'review', 'external', 'custom'] } };
  const tools = at('experience')?.allowed_tools?.join(', ');
  return [
    field('mutation-command', 'tests', 'Mutation command of your own', at('mutation')?.mutation_command, 'Only when pp-suite does not know the tool of your language.', 'sh scripts/mutation.sh', { optional: true, when: { mutation: ['close', 'close-ci'] } }),
    field('measure', 'interface', 'Command that measures it', at('experience')?.measure_command, 'It prints the numbers of speed or accessibility. The audit of each slice runs it.', 'npm run lighthouse', experience),
    field('allowed-tools', 'interface', 'Programs Claude may use to look', tools, 'To open the app and take pictures without asking each time. Write their names with commas.', 'playwright, lighthouse', experience),
  ];
}

const pick = (row, value) => ({ ...row, ...(row.options.find((o) => o.value === value) ?? row.options[0]) });

/** What is followed of the instructions written in each place: the project's, else the person's, else pp-suite's. */
const followed = (texts) => (texts.project ? 'project' : texts.personal ? 'personal' : 'default');
const FOLLOWED = { project: "This project's", personal: 'Yours, in every project' };
const followedLabel = (area, from) => FOLLOWED[from] ?? (area.defaults.length ? "pp-suite's" : 'None yet');
const instructionRows = (root, env) => AREAS.map((a) => {
  const { section, title, text, example } = INSTRUCTIONS[a.id];
  const texts = writtenIn(root, a.id, { env });
  const from = followed(texts);
  return { id: `instructions:${a.id}`, section, group: DOES, kind: 'instructions', title, value: from, label: followedLabel(a, from), text, placeholder: example, texts, hasDefault: a.defaults.length > 0, source: from === 'default' ? null : 'you' };
});

function workRows(root, model) {
  const now = readPace(root);
  const data = model.autonomy?.data;
  const choice = (id, title, value, options, more = {}) => pick({ id, section: 'work', kind: 'choice', title, options, source: null, ...more }, value);
  return [
    choice('offer', 'Offer Auto when I approve', data?.offer ? 'on' : 'off', YES_NO('One more option in the question you already get.', 'You are asked only about the slice itself.')),
    choice('small-debt', 'Write small debt down', data?.small_debt === false ? 'off' : 'on', YES_NO('In Auto it is written down, and you decide on all of it at the end.', 'In Auto you are asked about every debt.')),
    choice('parallel', 'Build several slices at once', now.pace === 'manual' ? 'off' : 'on', ON_OFF('Each slice gets its own folder and chat.', 'One slice at a time, in this chat.'), { group: 'Parallel' }),
    choice('opens', 'Who opens the chats', now.pace === 'automatic' ? 'pp-suite' : 'you', [{ value: 'you', label: 'You', text: 'pp-suite prepares the folders and joins the work.' }, { value: 'pp-suite', label: 'pp-suite', text: 'It also opens the chats. You only decide.' }], { group: 'Parallel', when: { parallel: 'on' } }),
    choice('chats', 'Chats at once', String(now.chats ?? CHATS), ['1', '2', '3'].map((n) => ({ value: n, label: n, text: '' })), { group: 'Parallel', when: { parallel: 'on', opens: 'pp-suite' } }),
    { id: 'cost', section: 'work', group: 'Parallel', kind: 'text', title: 'Most a run may spend, in USD', value: now.cost === undefined ? '' : String(now.cost), label: now.cost === undefined ? 'Not set' : `$${now.cost}`, text: 'No chat is opened without it. With a subscription it is what the use would cost through the API.', placeholder: '10', when: { parallel: 'on', opens: 'pp-suite' }, source: null },
    { id: 'sessions', section: 'work', group: 'Parallel', kind: 'text', title: 'Chats in a whole run', value: String(now.sessions ?? SESSIONS), label: String(now.sessions ?? SESSIONS), text: 'A run opens no more chats than these.', placeholder: String(SESSIONS), when: { parallel: 'on', opens: 'pp-suite' }, source: null },
    { id: 'install', section: 'work', group: 'Parallel', kind: 'text', title: 'Install command', value: now.install || '', label: now.install === false ? 'Nothing to install' : now.install || 'Not set', text: 'Gets the dependencies of each new folder.', placeholder: installFromLocks(root) ?? 'npm ci', when: { parallel: 'on' }, source: null },
    { id: 'prepare', section: 'work', group: 'Parallel', kind: 'text', title: 'Port and database command', value: now.prepare || '', label: now.prepare === false ? 'It needs none' : now.prepare || 'Not set', text: 'Gives each new folder a port and a local database of its own, so that two copies of the app do not clash.', placeholder: 'sh scripts/prepare-folder.sh', when: { parallel: 'on' }, source: null },
    ...mapRows(root, choice),
  ];
}

/** The map of the code is drawn from the whole project as slices close, so it goes with how the work moves, and not with one subject. */
function mapRows(root, choice) {
  const now = readMapSettings(root);
  const descriptions = existsSync(join(root, MAP_SETTINGS)) ? now.descriptions : recommendedDescriptions(root);
  const more = { group: 'Map of the code', when: { map: 'on' } };
  return [
    choice('map', 'Keep a map', now.html ? 'on' : 'off', ON_OFF('Each slice that closes redraws it, and your decisions link to it.', 'It is drawn only when asked.'), { group: more.group }),
    choice('map-open', 'Open it when a slice closes', now.open ? 'on' : 'off', YES_NO('Your browser opens it by itself.', 'You open it when you want.'), more),
    choice('map-descriptions', 'What each file is for', descriptions, [{ value: 'shared', label: 'Shared, in git', text: 'Written once for everyone who works here.' }, { value: 'clone', label: 'Only this copy', text: 'Nothing enters the repository. Each copy writes its own, which uses tokens.' }], more),
  ];
}

export const CYCLES = {
  light: { label: 'Light testing', text: 'The agent writes the tests and the code together, in one go. Faster.' },
  strict: { label: 'Strict testing', text: 'The agent writes the tests first and you approve them. Only then it writes the code. Safer, and it stops more.' },
};
const NEEDS_TESTS = [
  { value: 'required', label: 'Yes', text: 'A slice does not close without tests.' },
  { value: 'optional', label: 'No, but write it down', text: 'A slice may close without tests, and the missing ones are proposed as debt.' },
  { value: 'none', label: 'No', text: 'A slice may close without tests, and nobody is told.' },
];
const SCORES = [0.5, 0.6, 0.7, 0.8, 0.9];
const LINES = { least: 20, most: 2000 };

/**
 * The settings that are part of the design: where each is in the blueprint, and how its value is written there. Saving one is a change to
 * the design like any other (a change request, a new revision), and the person's Save is what accepts it.
 */
const DESIGN = {
  'size-limit': { path: ['budgets', 'max_slice_production_lines'], of: Number },
  cycle: { path: ['default_mode'], of: (v) => v },
  'tests-required': { path: ['test_policy'], of: (v) => v },
  'mutation-score': { path: ['budgets', 'min_mutation_score'], of: (v) => (v === 'none' ? undefined : Number(v)) },
};
function designRows(model) {
  const bp = model.blueprint.data;
  const own = bp.budgets?.min_mutation_score;
  const scores = [...new Set([...SCORES, ...(own === undefined ? [] : [own])])].sort((a, b) => a - b);
  const lines = String(bp.budgets?.max_slice_production_lines);
  const building = model.slices.find((s) => s.data.status === 'in_progress')?.data.id;
  const list = situation(model);
  const locked = building ? `It can change when ${building} closes.` : list && list.state !== 'ended' ? 'It can change when Auto ends, or when you stop it.' : null;
  const row = (id, section, title, rest) => ({ id, section, group: MEETS, title, design: true, ...(locked ? { locked } : {}), source: null, ...rest });
  const choice = (id, section, title, options, value, more) => pick(row(id, section, title, { kind: 'choice', options, ...more }), value);
  return [
    row('size-limit', 'planning', 'Size limit of a slice', { kind: 'text', brief: 'Up to ', unit: 'lines', value: lines, label: `${lines} lines`, text: 'The most code one slice may have, without its tests.', placeholder: '200' }),
    choice('cycle', 'tests', 'Cycle', Object.entries(CYCLES).map(([value, words]) => ({ value, ...words })), modeOf(bp), { brief: '' }),
    choice('tests-required', 'tests', 'Tests required', NEEDS_TESTS, testPolicy(bp)),
    choice('mutation-score', 'tests', 'Minimum mutation score', [{ value: 'none', label: 'None', text: 'No slice is stopped for its mutation score.' }, ...scores.map((n) => ({ value: String(n), label: `${Math.round(n * 1000) / 10}%`, text: 'A slice whose tests notice fewer of the small faults does not close.' }))], own === undefined ? 'none' : String(own)),
  ];
}

/** What the panel reads, from the project at `root`. `home` is where the tools of the person are looked for. */
export function readSettings(root, { home = homedir(), env = process.env } = {}) {
  const model = loadProject(root);
  const bp = model.blueprint?.data;
  if (!bp) return { noDesign: true, settings: [] };
  const main = paceFolder(root);
  const facts = model.facts ?? projectFacts(root);
  const list = model.standards?.data?.standards ?? [];
  const recommended = recommend(bp, facts);
  const at = { list, recommended, bp, facts, model };
  const pace = readPace(root);
  const [size, ...tests] = designRows(model);
  const found = foundHere(root, home);
  const rows = [
    ...workRows(root, model),
    size,
    ...tests.slice(0, 1),
    { id: 'test', section: 'tests', group: MEETS, brief: '', kind: 'text', title: 'Command that runs them all', value: pace.test ?? '', label: pace.test ?? 'Not set', text: 'Runs before each slice closes.', placeholder: testFromPackage(root) ?? 'npm test', source: null },
    ...tests.slice(1),
    mutationRow(at),
    ...carriedRows(at),
    ...Object.entries({ security: 'security', observability: 'monitoring', experience: 'interface', 'code-review': 'review' }).map(([id, section]) => standardRow(id, section, at)),
    ...scannerRows(at),
    standardRow('git', 'git', at),
    standardRow('ci', 'git', at),
    ...productionRows(root, at, found),
    ...toolRows(model),
    ...instructionRows(root, env),
  ];
  const order = (x) => SECTIONS.findIndex((a) => a.id === x.section) * 10 + GROUPS.indexOf(x.group);
  const settings = rows.sort((a, b) => order(a) - order(b));
  const has = new Set((bp.components ?? []).map((c) => c.kind));
  const chosenIn = (id) => settings.some((x) => x.section === id && x.kind !== 'instructions' && x.source && !['none', 'not_needed'].includes(x.value));
  const auto = situation(loadProject(main));
  const profile = list.map((s) => s.from_profile).find((name) => Object.hasOwn(PROFILES, name ?? '')) ?? null;
  return {
    project: bp.project?.name,
    ...(main === root ? {} : { readOnly: main }),
    ...(pace.problem ? { problem: pace.problem } : {}),
    seen: markOf(root, recommended, env),
    profile,
    own: PROFILE_STANDARDS.filter((id) => settings.find((s) => s.id === id).source === 'you'),
    profiles: Object.fromEntries(Object.entries(PROFILES).map(([name, { label, about }]) => [name, { label, about, values: Object.fromEntries(Object.entries(valuesOf(name, recommended)).map(([id, a]) => [id, { ...answerWords(id, a) }])) }])),
    leads: auto && auto.state !== 'ended' ? { value: 'auto', state: auto.state, done: auto.done, total: auto.total, line: auto.line, ...(auto.why ? { why: auto.why } : {}) } : { value: 'you' },
    auto: autoOf(root, model),
    sections: SECTIONS.map(({ kinds, ...x }) => (x.area ? { ...x, used: !kinds || kinds.some((k) => has.has(k)) || chosenIn(x.id) } : x)),
    needs: settings.filter((s) => s.needs).map(({ id, title, section, needs }) => ({ id, title, section, text: needs })),
    have: toolsHere(readInventory({ home, root, about: true, env })),
    found,
    mostTools: MOST_TOOLS,
    settings,
  };
}

/** The planned slices, for handing several over: the ones that can go, in the order they are built, and why the others cannot. */
function autoOf(root, model) {
  const { go, out } = choose(model, model.slices.filter((s) => s.data.status === 'planned').map((s) => s.data.id), Infinity);
  const cannot = cannotHere(root, model) ?? (go.length < 2 ? 'There are not two slices that can go together.' : null);
  return {
    cannot,
    most: MOST,
    proposed: choose(model).go.map((e) => e.data.id),
    slices: [...go.map((e) => ({ id: e.data.id, title: e.data.title, text: textOf(e) })), ...out.map((o) => ({ ...o, text: textOf(model.slices.find((s) => s.data.id === o.id)) }))],
  };
}

/** A mark of everything the settings are read from, so that what is saved is what the person saw. */
function markOf(root, recommended, env) {
  const hash = createHash('sha256').update(JSON.stringify(recommended));
  for (const file of [STANDARDS_FILE, PACE_FILE, AUTONOMY_FILE, TOOLS_FILE, MAP_SETTINGS, BLUEPRINT]) {
    const path = join(root, file);
    hash.update(`\n${file}\n`).update(existsSync(path) ? readFileSync(path) : '-');
  }
  for (const a of AREAS) hash.update(`\n${a.id}\n`).update(JSON.stringify(writtenIn(root, a.id, { env })));
  return hash.digest('hex').slice(0, 12);
}

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** The changes as the person asked for them, or a refusal: `{ profile, all, use: [ids], set: { id: value }, auto: { slices: [{ id, text }], stop_after }, reread: [slice ids], instructions: { area: { project, personal } }, tools: { role: [{ kind, name, access, access_reason }] } }`. */
export function parseChanges(text) {
  let asked;
  try {
    asked = JSON.parse(text);
  } catch {
    fail('the changes are not JSON, such as {"profile":"strict"} or {"set":{"security":"strict"}}');
  }
  if (!isObject(asked)) fail('the changes are an object, such as {"profile":"strict"} or {"set":{"security":"strict"}}');
  const extra = Object.keys(asked).find((k) => !['profile', 'all', 'use', 'set', 'auto', 'reread', 'instructions', 'tools'].includes(k));
  if (extra) fail(`unknown change "${extra}"; there are profile, all, use, set, auto, reread, instructions and tools`);
  const { profile, all = false, use = [], set = {}, auto, reread: read = [], instructions = {}, tools = {} } = asked;
  if (profile !== undefined && !Object.hasOwn(PROFILES, profile)) fail(`unknown profile ${profile}; there are ${Object.keys(PROFILES).join(', ')}`);
  if (typeof all !== 'boolean' || !Array.isArray(use) || !isObject(set) || !Array.isArray(read)) fail('all is true or false, use and reread are lists, and set is an object');
  if (profile === undefined && (all || use.length)) fail('all and use go with a profile');
  const unknown = use.find((id) => !PROFILE_STANDARDS.includes(id));
  if (unknown) fail(`a profile does not set ${unknown}`);
  const odd = Object.entries(set).find(([, v]) => typeof v !== 'string');
  if (odd) fail(`${odd[0]}: a value is text`);
  if (!isObject(instructions) || !Object.values(instructions).every(isObject)) fail('instructions are { "<area>": { "project": "<text>", "personal": "<text>" } }');
  for (const [area, places] of Object.entries(instructions)) {
    if (!Object.hasOwn(INSTRUCTIONS, area)) fail(`unknown area ${area}; there are ${Object.keys(INSTRUCTIONS).join(', ')}`);
    for (const [place, text] of Object.entries(places)) {
      if (!['project', 'personal'].includes(place)) fail(`instructions are for the project or personal, not "${place}"`);
      if (typeof text !== 'string' || text.length > INSTRUCTIONS_MOST) fail(`the instructions of ${area} are a text of up to ${INSTRUCTIONS_MOST} characters`);
    }
  }
  if (!isObject(tools) || !Object.values(tools).every((list) => Array.isArray(list) && list.every(isObject))) fail('tools are { "<role>": [{ "kind", "name" }] }, with an empty list for a role that needs none');
  const isStop = (n) => n === null || (Number.isInteger(n) && n > 0);
  if (auto !== undefined && !(isObject(auto) && Array.isArray(auto.slices) && auto.slices.every((s) => typeof s?.id === 'string' && typeof s.text === 'string') && isStop(auto.stop_after))) {
    fail('auto is { "slices": [{ "id", "text" }], "stop_after": a whole number, or null for not stopping }');
  }
  return { profile, all, use, set, reread: read, instructions, tools: toolsAsked(tools), ...(auto ? { auto } : {}) };
}

/** The tools of each role as they are recorded, or a refusal. The list of a role is whole: what is not in it is taken out. */
function toolsAsked(tools) {
  return Object.fromEntries(Object.entries(tools).map(([role, list]) => {
    if (!ROLES.some((r) => r.id === role)) fail(`unknown role ${role}; the roles are ${ROLES.map((r) => r.id).join(', ')}`);
    if (list.length > MOST_TOOLS) fail(`${role}: ${MOST_TOOLS} tools at most`);
    const its = list.map((t) => toolFromFlags({ adopt: String(t.name ?? ''), kind: t.kind, access: t.access, accessReason: t.access_reason?.trim() }, fail));
    if (its.some((t, i) => its.findIndex((x) => sameTool(x, t)) !== i)) fail(`${role} has the same tool twice`);
    return [role, its];
  }));
}

const COST_MOST = 500;
function textProblem(id, value) {
  if (id === 'size-limit') return /^\d+$/.test(value.trim()) && Number(value) >= LINES.least && Number(value) <= LINES.most ? null : `a whole number of lines, from ${LINES.least} to ${LINES.most}`;
  if (id === 'sessions') return /^\d+$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= 50 ? null : 'a whole number from 1 to 50';
  if (PRODUCTION_COMMANDS.some((c) => c.flag === id)) return productionProblem(value, id) ?? (toFill(value) ? `write yours in place of ${toFill(value)}` : null);
  if (id === 'allowed-tools') return namesIn(value).every((n) => /^[^"]{2,80}$/.test(n)) && new Set(namesIn(value)).size === namesIn(value).length ? null : 'names of 2 to 80 characters with commas between them, each once';
  if (id !== 'cost') return commandProblem(value);
  return Number(value) > 0 && Number(value) <= COST_MOST && value.trim() ? null : `a figure in USD above 0, up to ${COST_MOST}`;
}

const namesIn = (text) => text.split(',').map((x) => x.trim()).filter(Boolean);
const RULE_MOST = 300;
/** What a value of a setting means, or a refusal: one of its choices, the person's own rule, or what it waits for. */
function resolve(s, value) {
  if (['text', 'source'].includes(s.kind)) {
    if (s.optional && !value.trim()) return { value: '', label: 'Not set', text: '' };
    const problem = textProblem(s.id, value);
    if (problem) fail(`${s.title}: ${problem}`);
    const text = s.id === 'size-limit' ? String(Number(value)) : value.trim();
    return { value: text, label: s.unit ? `${text} ${s.unit}` : text, text: s.text };
  }
  const has = (x) => BY_ID.has(s.id) && s.options.some((o) => o.value === x);
  if (has('custom') && /^custom(:|$)/.test(value)) {
    const rule = value.slice('custom:'.length).trim();
    if (rule.length < 5 || rule.length > RULE_MOST || /[\r\n]/.test(rule)) fail(`${s.title}: write your own rule in one line, from 5 to ${RULE_MOST} characters`);
    return { value: `custom:${rule}`, label: 'Your own rule', text: rule };
  }
  if (s.later && /^later(:|$)/.test(value)) {
    const wait = s.later.find((w) => `later:${w.value}` === value) ?? fail(`${s.title}: say what it waits for: ${s.later.map((w) => `later:${w.value}`).join(', ')}`);
    return { value, label: 'Later', text: `Asked again when ${TRIGGERS[wait.value]}.` };
  }
  return s.options.find((o) => o.value === value) ?? fail(`${value || 'nothing'} is not a choice for ${s.title}; there are ${s.options.map((o) => o.value).join(', ')}`);
}

/** What goes inside a standard, and not in a file of its own. */
const CARRIED = new Set([...PRODUCTION_COMMANDS.map((c) => c.flag), 'mutation-command', 'measure', 'allowed-tools']);

/** HUMAN ONLY: run once the command that somebody wrote in the panel, before recording it. */
export function tryReading(root, command) {
  const problem = textProblem('errors', command);
  if (problem) fail(problem);
  const results = splitCommands(command).map((c) => tryCommand(root, c));
  const bad = results.find((r) => !r.works);
  return bad ?? { works: true, total: results.reduce((n, r) => n + r.total, 0), first: results.flatMap((r) => r.first).slice(0, 3), blind: results.flatMap((r) => r.blind) };
}

/** What would be saved and what would be kept, without writing anything: what the review shows, and what `applyChanges` carries out. */
export function previewChanges(root, asked, options) {
  const now = readSettings(root, options);
  if (now.noDesign) fail('there is no design yet (.architect/blueprint.yaml); the settings are decided after it');
  const row = new Map(now.settings.map((s) => [s.id, s]));
  const changes = [];
  const kept = [];
  const relabelled = [];
  for (const [id, value] of Object.entries(asked.set)) {
    const s = row.get(id) ?? fail(`unknown setting ${id}`);
    if (s.kind === 'area') fail(`${id} is not a setting`);
    if (s.kind === 'instructions') fail(`${id} goes in "instructions", with its text`);
    if (s.kind === 'tool') fail(`${id} goes in "tools", with the list of its tools`);
    const to = resolve(s, value);
    if (s.locked && to.value !== s.value) fail(`${s.title} is part of the design. ${s.locked}`);
    if (to.value !== s.value) changes.push({ id, title: s.title, from: s.value, fromLabel: s.label, to: to.value, toLabel: to.label, text: to.text });
  }
  const after = (id) => changes.find((c) => c.id === id)?.to ?? row.get(id).value;
  const isOn = ([id, values]) => [values].flat().includes(after(id).split(':')[0]);
  const off = changes.find((c) => ['text', 'source'].includes(row.get(c.id).kind) && CARRIED.has(c.id) && !Object.entries(row.get(c.id).when).every(isOn));
  if (off) fail(`${off.title} needs ${row.get(Object.keys(row.get(off.id).when)[0]).title} to be chosen first`);
  if (after('production') === 'on-approval' && !after('deploy')) fail('Deploy: write the command that deploys');
  if (asked.profile) {
    for (const id of PROFILE_STANDARDS) {
      if (Object.hasOwn(asked.set, id)) continue;
      const s = row.get(id);
      const to = now.profiles[asked.profile].values[id];
      if (s.source === 'you' && !asked.all && !asked.use.includes(id)) kept.push({ id, title: s.title, value: s.value, label: s.label, profileValue: to.value, profileLabel: to.label });
      else if (to.value !== s.value) changes.push({ id, title: s.title, from: s.value, fromLabel: s.label, to: to.value, toLabel: to.label, text: to.text, profile: asked.profile });
      else if (now.profile !== asked.profile || s.source === 'you') relabelled.push(id);
    }
  }
  for (const [id, asks] of Object.entries(asked.instructions)) {
    const change = instructionsChange(root, id, asks, row.get(`instructions:${id}`), options);
    if (change) changes.push(change);
  }
  for (const [role, tools] of Object.entries(asked.tools)) {
    const s = row.get(`tool:${role}`);
    const why = (list) => JSON.stringify(list.map((t) => t.access_reason ?? ''));
    const to = toolsValue(tools);
    if (to !== s.value || why(tools) !== why(s.tools)) changes.push({ id: s.id, title: s.title, from: s.value, fromLabel: s.label, to, toLabel: tools.length ? toolsLabel(tools) : 'Not needed', text: tools.flatMap((t) => (t.access_reason ? [`${t.name} may change things: ${t.access_reason}`] : [])).join(' '), tools });
  }
  const cycle = row.get('cycle');
  const ofDesign = now.settings.filter((s) => s.design && changes.some((c) => c.id === s.id)).map((s) => s.id);
  const planned = ofDesign.length ? fitting(root) : [];
  const odd = asked.reread.find((id) => !planned.some((s) => s.id === id));
  if (odd) fail(ofDesign.length ? `${odd} is not one of the planned slices that this change leaves behind` : 'reread goes with a change to the design');
  const auto = asked.auto && goodList(root, loadProject(root), asked.auto.slices.map((s) => s.id));
  return {
    seen: now.seen,
    ...(asked.profile ? { profile: asked.profile } : {}),
    changes,
    kept,
    relabelled,
    ...(ofDesign.length ? { design: { changes: ofDesign, planned, commits: canCommit(changedFiles(root)) } } : {}),
    ...(asked.profile === 'strict' && cycle.value === 'light' && !cycle.locked && asked.set.cycle !== 'strict' ? { suggested: { id: 'cycle', value: 'strict', title: cycle.title, label: cycle.label, toLabel: CYCLES.strict.label, text: CYCLES.strict.text } } : {}),
    ...(auto ? { auto: { slices: auto.map((e) => ({ id: e.data.id, title: e.data.title, text: textOf(e) })), stop_after: asked.auto.stop_after } } : {}),
    warnings: newWarnings(root, changes),
  };
}

/** What new instructions for an area would change, naming each file that is written or deleted, or null. */
function instructionsChange(root, id, asks, s, options) {
  const places = placesOf(root, id, options);
  const writes = Object.entries(asks).map(([from, text]) => ({ from, text: text.trim(), file: places.find((p) => p.from === from)?.file ?? fail('this machine names no home folder (HOME), so there is no place for instructions of your own') })).filter((w) => w.text !== s.texts[w.from]);
  if (!writes.length) return null;
  const next = followed({ ...s.texts, ...Object.fromEntries(writes.map((w) => [w.from, w.text])) });
  const label = followedLabel(AREAS.find((a) => a.id === id), next);
  const { title } = SECTIONS.find((x) => x.id === s.section);
  return {
    id: s.id, title: `${title}: ${s.title[0].toLowerCase()}${s.title.slice(1)}`, from: s.value, fromLabel: s.label, to: next, toLabel: next === s.value ? `${label}, changed` : label,
    text: writes.map((w) => (w.text ? `Goes in ${w.file}.` : `${w.file} is deleted.`)).join(' '), writes,
  };
}

/**
 * The unfinished slices planned against the design as it is now, which a change leaves one revision behind. One that was behind already is
 * left out: saying that it fits this change would also sign what changed before.
 */
function fitting(root) {
  const model = loadProject(root);
  const revision = model.blueprint.data.revision;
  const next = { ...model, blueprint: { ...model.blueprint, data: { ...model.blueprint.data, revision: revision + 1 } } };
  return behindDesign(next).here.filter((s) => s.data.blueprint_revision === revision).map((s) => ({ id: s.data.id, title: s.data.title }));
}

/** The checks that would start to complain about the standards with these changes: today S03, a standard the design says nothing about. */
function newWarnings(root, changes) {
  const changed = new Map(changes.filter((c) => BY_ID.has(c.id)).map((c) => [c.id, c.to]));
  if (!changed.size) return [];
  const model = loadProject(root);
  const words = () => validateModel(model).filter((f) => f.file === STANDARDS_FILE && f.rule === 'S03').map((f) => f.message);
  const before = new Set(words());
  const list = model.standards?.data?.standards ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const next = [...changed].filter(([, to]) => !/^(no|not_needed|undecided|later.*)$/.test(to)).map(([id, to]) => ({ id, decision: 'adopt', ...adoptOf(to), decided_by: 'preview', decided_on: today }));
  model.standards = { file: STANDARDS_FILE, data: { standards: [...list.filter((s) => !changed.has(s.id)), ...next] } };
  return words().filter((m) => !before.has(m));
}

const adoptOf = (value) => (value.startsWith('custom:') ? { choice: CUSTOM, details: value.slice('custom:'.length) } : { choice: value });
/** The flags of `ppc decide-standard` for a value of the panel. */
function answerFor(id, value) {
  if (['no', 'not_needed'].includes(value)) return { notNeeded: true, reason: NOT_NEEDED };
  if (value.startsWith('later')) return { later: true, trigger: id === 'mutation' ? 'high_risk_slice' : value.slice('later:'.length) };
  const { choice, details } = adoptOf(value);
  return { adopt: choice, details };
}

/** The change to the design, as `/pp-change` would leave it: the request that the person accepts by saving, the new revision, and the slices that they say still fit. */
function saveDesign(root, plan, fits, by) {
  const changes = plan.changes.filter((c) => plan.design.changes.includes(c.id));
  const names = changes.map((c) => c.title.toLowerCase()).join(', ');
  const { change } = openChange(root, {
    design: true,
    budgets: true,
    title: `Settings: ${names}`,
    problem: 'A person changed how this project works in the settings panel, and these settings are part of the design.',
    proposal: changes.map((c) => `- ${c.title}: ${c.fromLabel} -> ${c.toLabel} (${DESIGN[c.id].path.join('.')})`).join('\n'),
  });
  decideChange(root, change, { decision: 'accept', by });
  const file = join(root, BLUEPRINT);
  const text = readFileSync(file, 'utf8');
  const doc = parseDocument(text);
  for (const c of changes) {
    const { path, of } = DESIGN[c.id];
    const value = of(c.to);
    if (value === undefined) doc.deleteIn(path);
    else doc.setIn(path, value);
  }
  doc.set('revision', doc.get('revision') + 1);
  writeFileSync(file, doc.toString({ lineWidth: 0, flowCollectionPadding: /\{ /.test(text) }));
  writeConstitution(root);
  applyChange(root, change);
  if (fits.length) reread(root, { ids: fits, by });
  return { request: change, names };
}

/** Run `work`, and put these files back if it fails: the transaction of a transition covers `.sddpp/` only. */
function keepingFiles(files, work) {
  const before = files.map((f) => [f, existsSync(f) ? readFileSync(f) : null]);
  try {
    return work();
  } catch (error) {
    for (const [file, was] of before) {
      if (was) writeFileSync(file, was);
      else rmSync(file, { force: true });
    }
    throw error;
  }
}

/** The files of the project that git sees changed, by their name from `root`, or null outside git. */
function changedFiles(root) {
  try {
    const inside = git(root, ['rev-parse', '--show-prefix']).trim();
    return git(root, ['status', '--porcelain', '-z', '-uall', '--no-renames', '--', '.']).split('\0').filter(Boolean).map((l) => l.slice(3 + inside.length));
  } catch {
    return null;
  }
}

/** Whether the files that every change to the design writes had nothing else in them. */
const canCommit = (changed) => Boolean(changed) && ![BLUEPRINT, CONSTITUTION_FILE].some((f) => changed.includes(f));

/**
 * The commit of a change to the design, which goes apart from the code of a slice (`ppc check-git` reads it, and a slice cannot close over a
 * design that is not committed). It takes what this save wrote and nothing else: with one of those files changed before, it is the person's.
 */
function commitDesign(root, { request, names }, before) {
  const byHand = `Commit the change to the design on its own before the next slice: docs(design): ${request}, ${names}`;
  const after = before && changedFiles(root);
  if (!after || !canCommit(before)) return byHand;
  const files = after.filter((f) => !before.includes(f));
  try {
    git(root, ['add', '--', ...files]);
    git(root, ['commit', '-q', '-m', `docs(design): ${request}, ${names}`, '--', ...files]);
    return null;
  } catch {
    try {
      git(root, ['reset', '-q', '--', ...files]);
    } catch {
      // what could not be taken out of the index is still only added
    }
    return byHand;
  }
}

/** HUMAN ONLY: save several settings at once, or none. `seen` is the mark of what the person was looking at. */
export function applyChanges(root, asked, { by, seen, ...options } = {}) {
  if (!by?.trim()) fail('--by <name> is required (or set git config user.name): a person decides the settings');
  if (!seen) fail('--seen <mark> is required: the mark that ppc settings --json gave, so that what is saved is what was seen');
  const main = paceFolder(root);
  if (main !== root) fail(`the settings are changed in the main folder of the project: ${main}`);
  const before = changedFiles(root);
  const personal = Object.keys(asked.instructions).flatMap((id) => placesOf(root, id, options).filter((p) => p.from === 'personal').map((p) => p.path));
  const done = keepingFiles([join(root, BLUEPRINT), join(root, CONSTITUTION_FILE), ...personal], () => inTurn(root, () => {
    const plan = previewChanges(root, asked, options);
    if (plan.seen !== seen) fail('a setting changed since you looked. Nothing was saved: look again and save', 'STALE');
    if (plan.auto?.slices.some(({ id, text }) => asked.auto.slices.find((s) => s.id === id).text !== text)) fail('a slice changed since you looked. Nothing was saved: look again and save', 'STALE');
    if (!plan.changes.length && !plan.relabelled.length && !plan.auto) fail('nothing would change, so nothing was saved');
    const to = new Map(plan.changes.map((c) => [c.id, c.to]));
    if (asked.profile) {
      const values = valuesOf(asked.profile, recommend(loadProject(root).blueprint.data, projectFacts(root)));
      for (const id of [...plan.changes.filter((c) => c.profile).map((c) => c.id), ...plan.relabelled]) decideStandard(root, id, { by, ...flagsOf(values[id]), fromProfile: asked.profile });
    }
    for (const c of plan.changes.filter((x) => !x.profile && BY_ID.has(x.id) && x.id !== 'production')) decideStandard(root, c.id, { by, ...answerFor(c.id, c.to) });
    saveCarried(root, to, by, options);
    savePace(root, to, by);
    if (to.has('offer')) setOffer(root, to.get('offer'), { by });
    if (to.has('small-debt')) setSmallDebt(root, to.get('small-debt'), { by });
    if (to.has('code-scanner')) decideStandard(root, 'security', { by, codeScanner: to.get('code-scanner') === 'on' ? 'semgrep' : 'none' });
    const chosen = plan.changes.filter((c) => c.tools).map((c) => [c.id.slice('tool:'.length), c.tools]);
    if (chosen.length) setTools(root, Object.fromEntries(chosen), { by, none: NOT_NEEDED });
    if (['map', 'map-open', 'map-descriptions'].some((id) => to.has(id))) saveMap(root, to);
    for (const c of plan.changes) for (const w of c.writes ?? []) writePractice(root, c.id.slice('instructions:'.length), w.from, w.text, options);
    const design = plan.design && saveDesign(root, plan, asked.reread, by);
    if (plan.auto) addList(root, plan.auto.slices.map((s) => s.id), { by, ...(plan.auto.stop_after === null ? { noStop: true } : { stopAfter: plan.auto.stop_after }) });
    return design ? { ...plan, design: { ...plan.design, ...design } } : plan;
  }));
  const left = whatIsLeft(root, done.changes);
  const uncommitted = done.design && commitDesign(root, done.design, before);
  const open = changedFiles(root) ?? [];
  const ours = done.changes.flatMap((c) => c.writes ?? []).filter((w) => w.from === 'project' && open.includes(w.file)).map((w) => w.file);
  if (ours.length) left.push(`Commit ${ours.join(' and ')}: everyone who works here follows ${ours.length === 1 ? 'it' : 'them'} from then on.`);
  return { ...done, seen: readSettings(root, options).seen, left: uncommitted ? [uncommitted, ...left] : left };
}

const flagsOf = (a) => (a.decision === 'not_needed' ? { notNeeded: true, reason: a.reason } : { adopt: a.choice });

/** What the standards carry: the whole of production in one answer, so that a command that was taken out is out, and then what the others have. */
function saveCarried(root, to, by, options) {
  if ([...to.keys()].some((id) => id === 'production' || PRODUCTION_COMMANDS.some((c) => c.flag === id))) {
    const now = readSettings(root, options);
    const at = (id) => to.get(id) ?? now.settings.find((s) => s.id === id).value;
    const answer = answerFor('production', at('production'));
    const commands = PRODUCTION_COMMANDS.filter((c) => at(c.flag) && !(c.flag === 'deploy' && at('production') === 'platform')).map((c) => [c.flag, at(c.flag)]);
    const was = loadProject(root).standards?.data?.standards?.find((s) => s.id === 'production');
    const details = answer.adopt && answer.adopt === was?.choice ? was.details : undefined;
    decideStandard(root, 'production', { by, ...(details ? { details } : {}), ...Object.fromEntries(Object.entries(answer).filter(([, v]) => v !== undefined)), ...(answer.adopt ? Object.fromEntries(commands) : {}) });
  }
  if (to.has('mutation-command')) decideStandard(root, 'mutation', { by, command: to.get('mutation-command') || 'none' });
  if (to.has('measure')) decideStandard(root, 'experience', { by, ...(to.get('measure') ? { measure: to.get('measure') } : { measureNone: true, reason: 'No command measures it, decided in the settings panel' }) });
  if (to.has('allowed-tools')) decideStandard(root, 'experience', { by, tools: namesIn(to.get('allowed-tools')) });
}

function savePace(root, to, by) {
  if (!['parallel', 'opens', 'chats', 'sessions', 'cost', 'install', 'prepare', 'test'].some((id) => to.has(id))) return;
  const { pace } = readPace(root);
  const on = (to.get('parallel') ?? (pace === 'manual' ? 'off' : 'on')) === 'on';
  const opens = to.get('opens') ?? (pace === 'automatic' ? 'pp-suite' : 'you');
  setPace(root, [on ? (opens === 'pp-suite' ? 'automatic' : 'assisted') : 'manual'], { by, install: to.get('install'), prepare: to.get('prepare'), sessions: to.get('sessions'), test: to.get('test'), chats: to.get('chats'), cost: to.get('cost') });
}

function saveMap(root, to) {
  const before = readMapSettings(root);
  const html = (to.get('map') ?? (before.html ? 'on' : 'off')) === 'on';
  // turned on for the first time, where the descriptions live is what ppc recommends, unless the person says it
  const descriptions = to.get('map-descriptions') ?? (html && !existsSync(join(root, MAP_SETTINGS)) ? recommendedDescriptions(root) : before.descriptions);
  writeMapSettings(root, { html, open: (to.get('map-open') ?? (before.open ? 'on' : 'off')) === 'on', descriptions });
  if (html && descriptions === 'shared' && before.descriptions !== 'shared') shareDescriptions(root);
}

/** What saving does not do by itself, each in one line, after writing the project rules again. */
function whatIsLeft(root, changes) {
  const left = [];
  try {
    writeConstitution(root);
  } catch (error) {
    if (!(error instanceof ConstitutionError) && !(error instanceof LifecycleError)) throw error;
    left.push(`The project rules in CLAUDE.md were not written again: ${error.message}`);
  }
  const ids = new Set(changes.map((c) => c.id));
  const ci = ciWarning(root);
  if (ci && ['ci', 'git', 'mutation', 'test', 'code-scanner'].some((id) => ids.has(id))) left.push(ci.replace(/^pp-suite WARNING: /, ''));
  if (changes.some((c) => (c.id === 'mutation' && c.to.startsWith('close')) || (c.id === 'mutation-score' && c.to !== 'none'))) left.push('Mutation testing needs its tool: ppc mutation --setup says how.');
  if (changes.some((c) => c.id === 'map' && c.to === 'on')) left.push('The map is drawn with ppc map --html, or when the next slice closes.');
  for (const message of newWarningsNow(root, ids)) left.push(message);
  return left;
}
const newWarningsNow = (root, ids) => validateModel(loadProject(root)).filter((f) => f.rule === 'S03' && [...ids].some((id) => f.message.startsWith(`${id} `))).map((f) => f.message);

const width = (rows) => Math.max(...rows.map((r) => r.title.length)) + 2;
/** The same settings as text, for a terminal without the panel. */
export function renderSettings(now) {
  if (now.noDesign) return 'There is no design yet (.architect/blueprint.yaml); the settings are decided after it: /pp-design\n';
  const out = [`${now.project}`, ''];
  out.push(`Profile: ${now.profile ? PROFILES[now.profile].label : 'none yet'}${now.profile && now.own.length ? `. Your own: ${now.own.join(', ')}` : ''}`);
  out.push(now.leads.value === 'auto' ? now.leads.line : 'Who leads: you approve each slice before it is built');
  if (now.readOnly) out.push(`Here they are only shown. They are changed in the main folder: ${now.readOnly}`);
  if (now.problem) out.push(`A file cannot be read: ${now.problem}`);
  for (const n of now.needs) out.push(`Needs you: ${n.title}. ${n.text}`);
  const shown = now.settings.filter((s) => Object.entries(s.when ?? {}).every(([id, v]) => [v].flat().includes(now.settings.find((x) => x.id === id).value.split(':')[0])) && s.kind !== 'area');
  for (const section of now.sections) {
    const rows = shown.filter((s) => s.section === section.id);
    out.push('', section.title);
    for (const s of rows) out.push(`  ${s.title.padEnd(width(shown))}${s.label}${s.suggested ? `   (suggested: ${s.suggested.label})` : ''}`);
  }
  out.push('', 'To change them: /pp-settings, or ppc settings --profile <light|basic|strict> to see what a profile would change.');
  return `${out.join('\n')}\n`;
}

export function renderPreview(p, { saved = false } = {}) {
  const out = [saved ? `Saved ${p.changes.length} change${p.changes.length === 1 ? '' : 's'}.` : `${p.changes.length} change${p.changes.length === 1 ? '' : 's'}. Nothing is saved yet.`];
  for (const c of p.changes) out.push(`  ${c.title}: ${c.fromLabel} -> ${c.toLabel}`);
  for (const k of p.kept) out.push(`  Kept, you chose it: ${k.title}, ${k.label}${k.profileValue === k.value ? '' : ` (the profile's is ${k.profileLabel})`}`);
  if (p.auto) out.push(`  Auto, ${p.auto.slices.length} slices${p.auto.stop_after ? `, stopping when ${p.auto.stop_after} wait for you to look` : ', without stopping until the end'}: ${p.auto.slices.map((s) => s.title).join('; ')}`);
  if (p.design) out.push(`  Part of the design: ${saved ? `${p.design.request}, ` : ''}saved as a change request that the person accepts by saving${p.design.planned.length ? `. Planned before it: ${p.design.planned.map((s) => s.id).join(', ')} ("reread": [ids] says that they still fit)` : ''}`);
  if (p.suggested) out.push(`  Also suggested: ${p.suggested.toLabel}, with {"set":{"${p.suggested.id}":"${p.suggested.value}"}}`);
  for (const w of p.warnings) out.push(`  Warning: ${w}`);
  for (const l of p.left ?? []) out.push(`  Left: ${l}`);
  return `${out.join('\n')}\n`;
}
