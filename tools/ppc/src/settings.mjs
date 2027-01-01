// Every setting of a project in one place (`ppc settings`, docs/settings-plan.md). It keeps no copy: it reads the files that hold each
// setting today, and saves through the functions that own them, so a rule is written once. `/pp-settings` draws what this returns.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { AUTONOMY_FILE, cannotHere, choose, MOST, situation, textOf } from './autonomy.mjs';
import { ConstitutionError, writeConstitution } from './constitution.mjs';
import { addList, goodList, setOffer, setSmallDebt } from './delegate.mjs';
import { shareDescriptions } from './floorplan.mjs';
import { ciWarning } from './install.mjs';
import { readInventory } from './inventory.mjs';
import { decideStandard, decideTool, decideTools, inTurn, LifecycleError, setPace } from './lifecycle.mjs';
import { loadProject } from './load.mjs';
import { MAP_SETTINGS, readMapSettings, recommendedDescriptions, writeMapSettings } from './mapflow.mjs';
import { ciHost } from './mutationchoice.mjs';
import { CHATS, commandProblem, PACE_FILE, paceFolder, readPace, testFromPackage } from './pace.mjs';
import { installFromLocks } from './parallel.mjs';
import { modeOf, testPolicy } from './policy.mjs';
import { AREAS, practiceOf } from './practices.mjs';
import { PROFILES, PROFILE_STANDARDS, valuesOf } from './profiles.mjs';
import { isOwnSkill } from './skills.mjs';
import { BY_ID, mayBeNotNeeded, projectFacts, recommend, TRIGGERS, triggerFired } from './standards.mjs';
import { ROLES, rolesFor } from './tools.mjs';
import { validateModel } from './validate.mjs';

const fail = (message, code) => {
  throw Object.assign(new LifecycleError(message), code ? { code } : {});
};
const NOT_NEEDED = 'Not needed, decided in the settings panel';
const STANDARDS_FILE = '.sddpp/standards.yaml';
const TOOLS_FILE = '.sddpp/tools.yaml';

export const SECTIONS = [
  { id: 'work', title: 'Work' },
  { id: 'tests', title: 'Tests' },
  { id: 'quality', title: 'Quality' },
  { id: 'git', title: 'Git & CI' },
  { id: 'tools', title: 'Tools' },
];

/** The choices of the standards in the words of the panel: shorter than `choices` in standards.mjs, which is what the agent follows. */
export const CHOICE_WORDS = {
  security: {
    basic: { label: 'Basic', text: 'No secrets in the repository, input is validated, and dependencies are checked.' },
    strict: { label: 'Strict', text: 'Basic, plus a threat model, permissions reviewed in every audit, and security tests.' },
  },
  observability: {
    errors: { label: 'Errors', text: 'Errors are logged with enough context to find their cause.' },
    'logs-metrics': { label: 'Logs and metrics', text: 'Structured logs, plus requests, failures and how long they take.' },
  },
  experience: {
    glance: { label: 'Glance', text: 'You look at what each slice built when it closes.' },
    review: { label: 'Review', text: 'Glance, plus a review of the whole when a capability is complete.' },
    external: { label: 'External', text: 'Review, plus a guide for somebody else to try it.' },
  },
  'code-review': {
    none: { label: 'None', text: 'No review runs when a slice closes. The tests are the check.' },
    light: { label: 'Light', text: 'A quick review runs before a slice closes. What it finds becomes proposed debt.' },
    full: { label: 'Full', text: 'Light, plus a clean-up pass. Costs more in each slice.' },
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
const standardValue = (a) => (!a ? 'undecided' : a.decision === 'adopt' ? a.choice : a.decision);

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
  const r = recommended[id];
  const late = own?.decision === 'later' && triggerFired(own.trigger, bp, facts);
  const differs = (!own && !BY_ID.get(id).optional) || late || (own && own.choice === 'local' && id === 'ci' && r.choice !== 'local' && r.decision === 'adopt');
  return {
    id, section, kind: 'choice', title: TITLES[id] ?? BY_ID.get(id).title, ...now,
    options: choices.some((c) => c.value === now.value) ? choices : [now, ...choices],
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
  const options = [no, { value: 'close', ...words.close }, ...(ciHost(model) || value === 'close-ci' ? [{ value: 'close-ci', ...words['close-ci'] }] : []), ...(value === 'later' ? [answerWords('mutation', own)] : [])];
  return { id: 'mutation', section: 'tests', kind: 'choice', title: 'Mutation testing', ...options.find((o) => o.value === value), options, source: own ? 'you' : null };
}

const toolValue = (e) => (e.decision !== 'adopt' ? { later: 'later', not_needed: 'none' }[e.decision] : [e.tool.kind, e.tool.name, ...(e.tool.access ? [e.tool.access] : [])].join(':'));

function toolRows(model, standards, inventory) {
  const bp = model.blueprint.data;
  const decided = new Map((model.tools?.data?.tools ?? []).filter(decidedOf).map((e) => [e.role, e]));
  const applies = new Set(rolesFor({ kinds: new Set((bp.components ?? []).map((c) => c.kind)), screens: model.ui?.data?.screens ?? [], standards }).map((r) => r.id));
  const have = [
    ...[...inventory.skills.filter((s) => !isOwnSkill(s.name)), ...(inventory.builtIn ?? [])].map((s) => ({ value: `skill:${s.name}`, label: s.name, text: 'A skill you have.' })),
    ...inventory.plugins.map((p) => ({ value: `plugin:${p.name}`, label: `${p.name} (plugin)`, text: 'A plugin you have.' })),
    ...inventory.mcp.map((m) => ({ value: `mcp:${m.name}:read-only`, label: `${m.name} (MCP, read only)`, text: 'An MCP server you have, used only to read.' })),
  ].filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i);
  return ROLES.filter((r) => applies.has(r.id) || decided.has(r.id)).map((r) => {
    const own = decided.get(r.id);
    const about = `${r.for[0].toUpperCase()}${r.for.slice(1)}.`;
    const none = { value: 'none', label: 'None', text: about };
    const now = !own ? { value: 'undecided', label: 'None yet', text: about } : own.decision === 'later' ? { value: 'later', label: 'Later', text: about } : own.decision === 'not_needed' ? none : { value: toolValue(own), label: own.tool.name, text: about };
    const options = [...(now.value === 'none' ? [] : [now]), none, ...have.filter((o) => o.value !== now.value)];
    return { id: `tool:${r.id}`, section: 'tools', group: 'What this project can use', kind: 'choice', title: r.title, ...now, options, source: own ? 'you' : null };
  });
}

const pick = (row, value) => ({ ...row, ...(row.options.find((o) => o.value === value) ?? row.options[0]) });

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
    { id: 'install', section: 'work', group: 'Parallel', kind: 'text', title: 'Install command', value: now.install || '', label: now.install === false ? 'Nothing to install' : now.install || 'Not set', text: 'Gets the dependencies of each new folder.', placeholder: installFromLocks(root) ?? 'npm ci', when: { parallel: 'on' }, source: null },
  ];
}

const designRow = (id, section, title, label, text, chat) => ({ id, section, group: 'Part of the design', kind: 'design', title, value: label, label, text, chat: `/pp-change ${chat}`, source: null });
export const CYCLES = {
  light: { label: 'Light testing', text: 'The agent writes the tests and the code together, in one go. Faster.' },
  strict: { label: 'Strict testing', text: 'The agent writes the tests first and you approve them. Only then it writes the code. Safer, and it stops more.' },
};
const STRICT_CYCLE = '/pp-change use strict testing in this project (default_mode: strict)';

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
  const mode = modeOf(bp);
  const other = mode === 'light' ? 'strict' : 'light';
  const pace = readPace(root);
  const map = readMapSettings(root);
  const own = AREAS.filter((a) => practiceOf(root, a.id, { env }).from !== 'default').length;
  const score = bp.budgets?.min_mutation_score;
  const production = standardRow('production', 'git', at);
  const settings = [
    ...workRows(root, model),
    designRow('size-limit', 'work', 'Size limit', `${bp.budgets?.max_slice_production_lines} lines`, 'The most code one slice may have, without its tests.', 'the size limit of a slice'),
    { id: 'test', section: 'tests', kind: 'text', title: 'Command that runs them all', value: pace.test ?? '', label: pace.test ?? 'Not set', text: 'Runs before each slice closes.', placeholder: testFromPackage(root) ?? 'npm test', source: null },
    mutationRow(at),
    { ...designRow('cycle', 'tests', 'Cycle', CYCLES[mode].label, CYCLES[mode].text, `use ${other} testing in this project (default_mode: ${other})`), value: mode, options: Object.entries(CYCLES).map(([value, words]) => ({ value, ...words })) },
    designRow('tests-required', 'tests', 'Tests required', testPolicy(bp) === 'required' ? 'Yes' : 'No', 'Whether a slice can close without tests.', 'whether tests are required (test_policy)'),
    designRow('mutation-score', 'tests', 'Minimum mutation score', score === undefined ? 'None' : String(score), 'A slice with a lower score does not close.', 'the minimum mutation score'),
    ...['security', 'observability', 'experience', 'code-review'].map((id) => standardRow(id, 'quality', at)),
    standardRow('git', 'git', at),
    standardRow('ci', 'git', at),
    // adopting it takes the project's own commands, so it is set up in the chat, where each one is asked
    { ...production, kind: 'chat', action: production.source ? 'Change' : 'Set up', options: undefined, ...(production.source ? {} : { label: 'Not set', text: 'Optional. Only for a project that is deployed.' }), chat: '/pp-standards production' },
    ...toolRows(model, list, readInventory({ home, root })),
    { id: 'practices', section: 'tools', group: 'Yours', kind: 'chat', action: 'Open', title: 'Practices', value: String(own), label: own ? `${own} of yours` : 'The defaults', text: 'How each kind of work is done here.', chat: '/pp-practices', source: null },
    pick({ id: 'map', section: 'tools', group: 'Yours', kind: 'choice', title: 'Map of the code', options: ON_OFF('Each slice that closes redraws it, and your decisions link to it.', 'It is drawn only when asked.'), source: null }, map.html ? 'on' : 'off'),
  ];
  const auto = situation(loadProject(main));
  const profile = list.map((s) => s.from_profile).find((name) => Object.hasOwn(PROFILES, name ?? '')) ?? null;
  return {
    project: bp.project?.name,
    ...(main === root ? {} : { readOnly: main }),
    ...(pace.problem ? { problem: pace.problem } : {}),
    seen: markOf(root, recommended),
    profile,
    own: PROFILE_STANDARDS.filter((id) => settings.find((s) => s.id === id).source === 'you'),
    profiles: Object.fromEntries(Object.entries(PROFILES).map(([name, { label, about }]) => [name, { label, about, values: Object.fromEntries(Object.entries(valuesOf(name, recommended)).map(([id, a]) => [id, { ...answerWords(id, a) }])) }])),
    leads: auto && auto.state !== 'ended' ? { value: 'auto', state: auto.state, done: auto.done, total: auto.total, line: auto.line, ...(auto.why ? { why: auto.why } : {}) } : { value: 'you' },
    auto: autoOf(root, model),
    sections: SECTIONS,
    needs: settings.filter((s) => s.needs).map(({ id, title, section, needs }) => ({ id, title, section, text: needs })),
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
function markOf(root, recommended) {
  const hash = createHash('sha256').update(JSON.stringify(recommended));
  for (const file of [STANDARDS_FILE, PACE_FILE, AUTONOMY_FILE, TOOLS_FILE, MAP_SETTINGS, '.architect/blueprint.yaml']) {
    const path = join(root, file);
    hash.update(`\n${file}\n`).update(existsSync(path) ? readFileSync(path) : '-');
  }
  return hash.digest('hex').slice(0, 12);
}

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** The changes as the person asked for them, or a refusal: `{ profile, all, use: [ids], set: { id: value }, auto: { slices: [{ id, text }], stop_after } }`. */
export function parseChanges(text) {
  let asked;
  try {
    asked = JSON.parse(text);
  } catch {
    fail('the changes are not JSON, such as {"profile":"strict"} or {"set":{"security":"strict"}}');
  }
  if (!isObject(asked)) fail('the changes are an object, such as {"profile":"strict"} or {"set":{"security":"strict"}}');
  const extra = Object.keys(asked).find((k) => !['profile', 'all', 'use', 'set', 'auto'].includes(k));
  if (extra) fail(`unknown change "${extra}"; there are profile, all, use, set and auto`);
  const { profile, all = false, use = [], set = {}, auto } = asked;
  if (profile !== undefined && !Object.hasOwn(PROFILES, profile)) fail(`unknown profile ${profile}; there are ${Object.keys(PROFILES).join(', ')}`);
  if (typeof all !== 'boolean' || !Array.isArray(use) || !isObject(set)) fail('all is true or false, use is a list, and set is an object');
  if (profile === undefined && (all || use.length)) fail('all and use go with a profile');
  const unknown = use.find((id) => !PROFILE_STANDARDS.includes(id));
  if (unknown) fail(`a profile does not set ${unknown}`);
  const odd = Object.entries(set).find(([, v]) => typeof v !== 'string');
  if (odd) fail(`${odd[0]}: a value is text`);
  const isStop = (n) => n === null || (Number.isInteger(n) && n > 0);
  if (auto !== undefined && !(isObject(auto) && Array.isArray(auto.slices) && auto.slices.every((s) => typeof s?.id === 'string' && typeof s.text === 'string') && isStop(auto.stop_after))) {
    fail('auto is { "slices": [{ "id", "text" }], "stop_after": a whole number, or null for not stopping }');
  }
  return { profile, all, use, set, ...(auto ? { auto } : {}) };
}

const COST_MOST = 500;
function textProblem(id, value) {
  if (id !== 'cost') return commandProblem(value);
  return Number(value) > 0 && Number(value) <= COST_MOST && value.trim() ? null : `a figure in USD above 0, up to ${COST_MOST}`;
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
    if (s.kind === 'design') fail(`${s.title} is part of the design: it changes with ${s.chat}`);
    if (s.kind === 'chat') fail(`${s.title} is set up in the chat: ${s.chat}`);
    if (s.kind === 'text') {
      const problem = textProblem(id, value);
      if (problem) fail(`${s.title}: ${problem}`);
    }
    const to = s.kind === 'text' ? { value: value.trim(), label: value.trim(), text: s.text } : s.options.find((o) => o.value === value) ?? fail(`${value || 'nothing'} is not a choice for ${s.title}; there are ${s.options.map((o) => o.value).join(', ')}`);
    if (to.value !== s.value) changes.push({ id, title: s.title, from: s.value, fromLabel: s.label, to: to.value, toLabel: to.label, text: to.text });
  }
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
  const cycle = row.get('cycle');
  const auto = asked.auto && goodList(root, loadProject(root), asked.auto.slices.map((s) => s.id));
  return {
    seen: now.seen,
    ...(asked.profile ? { profile: asked.profile } : {}),
    changes,
    kept,
    relabelled,
    ...(asked.profile === 'strict' && cycle.value === 'light' ? { suggested: { id: 'cycle', title: 'Cycle', label: cycle.label, toLabel: CYCLES.strict.label, text: CYCLES.strict.text, chat: STRICT_CYCLE } } : {}),
    ...(auto ? { auto: { slices: auto.map((e) => ({ id: e.data.id, title: e.data.title, text: textOf(e) })), stop_after: asked.auto.stop_after } } : {}),
    warnings: newWarnings(root, changes),
  };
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
  const next = [...changed].filter(([, to]) => !['no', 'not_needed', 'undecided', 'later'].includes(to)).map(([id, choice]) => ({ id, decision: 'adopt', choice, decided_by: 'preview', decided_on: today }));
  model.standards = { file: STANDARDS_FILE, data: { standards: [...list.filter((s) => !changed.has(s.id)), ...next] } };
  return words().filter((m) => !before.has(m));
}

/** HUMAN ONLY: save several settings at once, or none. `seen` is the mark of what the person was looking at. */
export function applyChanges(root, asked, { by, seen, ...options } = {}) {
  if (!by?.trim()) fail('--by <name> is required (or set git config user.name): a person decides the settings');
  if (!seen) fail('--seen <mark> is required: the mark that ppc settings --json gave, so that what is saved is what was seen');
  const main = paceFolder(root);
  if (main !== root) fail(`the settings are changed in the main folder of the project: ${main}`);
  const done = inTurn(root, () => {
    const plan = previewChanges(root, asked, options);
    if (plan.seen !== seen) fail('a setting changed since you looked. Nothing was saved: look again and save', 'STALE');
    if (plan.auto?.slices.some(({ id, text }) => asked.auto.slices.find((s) => s.id === id).text !== text)) fail('a slice changed since you looked. Nothing was saved: look again and save', 'STALE');
    if (!plan.changes.length && !plan.relabelled.length && !plan.auto) fail('nothing would change, so nothing was saved');
    const to = new Map(plan.changes.map((c) => [c.id, c.to]));
    if (asked.profile) {
      const values = valuesOf(asked.profile, recommend(loadProject(root).blueprint.data, projectFacts(root)));
      for (const id of [...plan.changes.filter((c) => c.profile).map((c) => c.id), ...plan.relabelled]) decideStandard(root, id, { by, ...flagsOf(values[id]), fromProfile: asked.profile });
    }
    for (const c of plan.changes.filter((x) => !x.profile && BY_ID.has(x.id))) decideStandard(root, c.id, { by, ...(['no', 'not_needed'].includes(c.to) ? { notNeeded: true, reason: NOT_NEEDED } : { adopt: c.to }) });
    savePace(root, to, by);
    if (to.has('offer')) setOffer(root, to.get('offer'), { by });
    if (to.has('small-debt')) setSmallDebt(root, to.get('small-debt'), { by });
    for (const [id, value] of to) {
      if (!id.startsWith('tool:')) continue;
      const role = id.slice('tool:'.length);
      if (value === 'none') decideTool(root, role, { by, notNeeded: true, reason: NOT_NEEDED });
      else decideTools(root, { by, use: `${role}=${value}` });
    }
    if (to.has('map')) saveMap(root, to.get('map') === 'on');
    if (plan.auto) addList(root, plan.auto.slices.map((s) => s.id), { by, ...(plan.auto.stop_after === null ? { noStop: true } : { stopAfter: plan.auto.stop_after }) });
    return plan;
  });
  return { ...done, seen: readSettings(root, options).seen, left: whatIsLeft(root, done.changes) };
}

const flagsOf = (a) => (a.decision === 'not_needed' ? { notNeeded: true, reason: a.reason } : { adopt: a.choice });

function savePace(root, to, by) {
  if (!['parallel', 'opens', 'chats', 'cost', 'install', 'test'].some((id) => to.has(id))) return;
  const { pace } = readPace(root);
  const on = (to.get('parallel') ?? (pace === 'manual' ? 'off' : 'on')) === 'on';
  const opens = to.get('opens') ?? (pace === 'automatic' ? 'pp-suite' : 'you');
  setPace(root, [on ? (opens === 'pp-suite' ? 'automatic' : 'assisted') : 'manual'], { by, install: to.get('install'), test: to.get('test'), chats: to.get('chats'), cost: to.get('cost') });
}

function saveMap(root, on) {
  const before = readMapSettings(root);
  // turned on for the first time, where the descriptions live is what ppc recommends; `ppc map --descriptions` changes it
  const descriptions = on && !existsSync(join(root, MAP_SETTINGS)) ? recommendedDescriptions(root) : before.descriptions;
  writeMapSettings(root, { ...before, html: on, descriptions });
  if (on && descriptions === 'shared' && before.descriptions !== 'shared') shareDescriptions(root);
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
  if (ci && ['ci', 'git', 'mutation', 'test'].some((id) => ids.has(id))) left.push(ci.replace(/^pp-suite WARNING: /, ''));
  if (changes.some((c) => c.id === 'mutation' && c.to !== 'no')) left.push('Mutation testing needs its tool: ppc mutation --setup says how.');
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
  const shown = now.settings.filter((s) => Object.entries(s.when ?? {}).every(([id, v]) => now.settings.find((x) => x.id === id).value === v));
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
  if (p.suggested) out.push(`  Also suggested: ${p.suggested.toLabel}, with ${p.suggested.chat}`);
  for (const w of p.warnings) out.push(`  Warning: ${w}`);
  for (const l of p.left ?? []) out.push(`  Left: ${l}`);
  return `${out.join('\n')}\n`;
}
