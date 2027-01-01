// What the settings panel knows, apart from how it is drawn, so that it is tested without Claude Code (tools/ppc/test/panel.test.mjs).
// `settings` is what `ppc settings --json` prints. The draft is what the person changed and has not saved:
//   { profile, all, use: [ids], set: { id: value }, texts: { id: { project, personal } }, tools: { id: [tool] }, auto: null | { slices: [ids], stopAfter }, limits: null | { five_hour, seven_day, usd } }

export const EMPTY = { profile: null, all: false, use: [], set: {}, texts: {}, tools: {}, auto: null, limits: null };
export const NO_LIMITS = { five_hour: '', seven_day: '', usd: '' };
export const TABS = [{ id: 'overview', title: 'Overview' }, { id: 'work', title: 'Work' }, { id: 'areas', title: 'Areas' }];

const rowOf = (settings, id) => settings.settings.find((s) => s.id === id);
const without = (set, id) => Object.fromEntries(Object.entries(set).filter(([k]) => k !== id));

const isValue = (row, text) => row.kind !== 'text' || text.trim() !== '';
/** What a setting has once the profile of the draft is counted, and before the person's own change. */
function base(settings, draft, row) {
  const given = draft.profile && settings.profiles[draft.profile].values[row.id];
  const mine = row.source === 'you' && !draft.all && !draft.use.includes(row.id);
  return given && !mine ? { ...given, fromProfile: true } : { value: row.value, label: row.label, text: row.text };
}

/** The words of a value that is not one of the choices: the person's own rule, what a standard waits for, or a text. */
function wordsOf(row, value) {
  const option = row.options?.find((o) => o.value === value);
  if (option) return option;
  if (row.options && value.startsWith('custom:')) return { value, label: 'Your own rule', text: value.slice('custom:'.length) };
  const wait = row.later?.find((w) => `later:${w.value}` === value);
  if (wait) return { value, label: 'Later', text: `You are asked again when this happens: ${wait.label[0].toLowerCase()}${wait.label.slice(1)}.` };
  if (row.kind === 'source' && value) return { value, label: plural(commandsIn(value).length, 'command'), text: row.text };
  return { value, label: value && row.unit ? `${value} ${row.unit}` : value || (row.optional ? 'Not set' : 'Empty'), text: row.text };
}

/** A setting as the panel shows it: what it would be, whether that is not saved yet, and what it was. */
export function shown(settings, draft, id) {
  const row = rowOf(settings, id);
  if (row.kind === 'instructions') return shownInstructions(settings, draft, row);
  if (row.kind === 'tool') return shownTools(draft, row);
  // a field that the person emptied keeps what was there, unless it may be empty
  const own = Object.hasOwn(draft.set, id) && (isValue(row, draft.set[id]) || row.optional);
  const now = own ? wordsOf(row, draft.set[id]) : base(settings, draft, row);
  return { ...row, ...now, changed: now.value !== row.value, was: row.label, yours: own || (row.source === 'you' && !now.fromProfile) };
}

/** Whether the panel shows a setting: not one that another setting, or who leads, turns off. What is not shown is neither counted nor saved. */
const applies = (settings, draft, row) => Object.entries(row.when ?? {}).every(([id, value]) => [value].flat().includes(shown(settings, draft, id).value.split(':')[0]))
  && !(row.id === 'small-debt' && leadsOf(settings, draft) !== 'auto') && !(row.id === 'offer' && leadsOf(settings, draft) !== 'you');
/** The settings of a section that apply. */
export const rowsOf = (settings, draft, section) => settings.settings.filter((s) => s.section === section && applies(settings, draft, s)).map((s) => shown(settings, draft, s.id));

/** Which choice of the list a value is: `custom:<rule>` is `custom`, and `later:<what>` is `later`. */
export const choiceOf = (row) => (row.options?.some((o) => o.value === row.value) ? row.value : row.value.split(':')[0]);
/** The value that a choice of the list starts as: what the person had written, or the first thing a standard can wait for. */
export function startOf(settings, id, choice) {
  const row = rowOf(settings, id);
  if (choice === choiceOf(row)) return row.value;
  return choice === 'custom' ? 'custom:' : choice === 'later' && row.later ? `later:${row.later[0].value}` : choice;
}

// ── where errors and alerts come from: one or several commands in one line, as `ppc` keeps them ──
export const commandsIn = (text) => text.split(';;').map((x) => x.trim()).filter(Boolean);
export const SOURCES_MOST = 6;
/** Why a command cannot be tried or added yet, or null. */
export const sourceProblem = (text) => (!text.trim() ? 'Write the command, or choose a tool.' : /<[a-z]+>/.test(text) ? `Write yours in place of ${/<[a-z]+>/.exec(text)[0]}.` : null);
export const addSource = (settings, draft, id, text) => choose(settings, draft, id, [...new Set([...commandsIn(shown(settings, draft, id).value), ...commandsIn(text)])].join(' ;; '));
export const removeSource = (settings, draft, id, command) => choose(settings, draft, id, commandsIn(shown(settings, draft, id).value).filter((c) => c !== command).join(' ;; '));

// ── the tools of a role ──────────────────────────────────────────
const ACCESS = { 'read-only': ' (read only)', 'read-write': ' (may change things)' };
const keyOf = (tool) => `${tool.kind}:${tool.name}`;
const isSame = (a, b) => keyOf(a) === keyOf(b);
const whole = (tools) => JSON.stringify(tools.map((t) => [t.kind, t.name, t.access ?? '', t.access_reason ?? '']));
/** The tools of a role, as the draft has them or as they are saved. */
export const chosenOf = (settings, draft, id) => draft.tools[id] ?? rowOf(settings, id).tools;
function shownTools(draft, row) {
  const tools = draft.tools[row.id];
  if (!tools) return { ...row, changed: false, was: row.label, yours: false };
  return { ...row, tools, value: tools.length ? 'chosen' : 'none', label: tools.map((t) => `${t.name}${ACCESS[t.access] ?? ''}`).join(', ') || 'Not needed', changed: true, was: row.label, yours: false };
}
const isOpen = (row) => ['undecided', 'later'].includes(row.value);
/** Keep the whole list of a role. The same list as the saved one is no change; an empty one says that nothing is needed. */
function keep(settings, draft, id, tools) {
  const row = rowOf(settings, id);
  const isSaved = whole(tools) === whole(row.tools) && !(isOpen(row) && !tools.length);
  return { ...draft, tools: isSaved ? without(draft.tools, id) : { ...draft.tools, [id]: tools } };
}
export const notNeeded = (settings, draft, id) => keep(settings, draft, id, []);
/** Add a tool to a role. One that is there already takes what is said of it now. */
export const addTool = (settings, draft, id, { kind, name, access, access_reason: why }) => keep(settings, draft, id, [
  ...chosenOf(settings, draft, id).filter((t) => !isSame(t, { kind, name })),
  { kind, name, ...(kind === 'mcp' ? { access } : {}), ...(kind === 'mcp' && access === 'read-write' ? { access_reason: why.trim() } : {}) },
]);
/** Take a tool out. With none left, a role that nobody had decided goes back to that. */
export function removeTool(settings, draft, id, tool) {
  const left = chosenOf(settings, draft, id).filter((t) => !isSame(t, tool));
  return !left.length && isOpen(rowOf(settings, id)) ? { ...draft, tools: without(draft.tools, id) } : keep(settings, draft, id, left);
}
/** From here on the panel says that they are many: an agent with many tools takes the wrong one more often. */
export const MANY_TOOLS = 4;
const LIST_MOST = 8;
/** What this computer has for a role, or for any, that holds every word and is not chosen yet: `{ tools, total }`, a few at most. */
export function haveFor(settings, draft, id, { find, scope }) {
  const role = id.slice('tool:'.length);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const mine = chosenOf(settings, draft, id);
  const all = settings.have.filter((t) => (scope === 'all' || t.fits.includes(role)) && !mine.some((x) => isSame(x, t)) && words.every((w) => `${t.name} ${t.text} ${t.type}`.toLowerCase().includes(w)));
  return { tools: all.slice(0, LIST_MOST), total: all.length };
}
export const isHere = (settings, tool) => settings.have.some((t) => isSame(t, tool));
/** The plugins for what the project already uses, with the proof, until they are chosen. */
export const foundFor = (settings, draft, id) => settings.found.filter((f) => `tool:${f.role}` === id && !chosenOf(settings, draft, id).some((t) => t.name === f.plugin.name));
/** Why a tool written by hand cannot be added yet, or null. */
export function handProblem({ kind, name, access, access_reason: why }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{1,79}$/.test(name.trim())) return 'Write its name as Claude Code shows it, without spaces.';
  return kind === 'mcp' && access === 'read-write' && !(why ?? '').trim() ? 'Say why it has to change things.' : null;
}
export const installsWords = (n) => (n === undefined ? '' : n >= 1000 ? `${Math.round(n / 1000)}k installs` : `${n} installs`);

/** Choose a value. Back to what it was, it is no longer a change. */
export function choose(settings, draft, id, value) {
  const set = without(draft.set, id);
  return { ...draft, set: value === base(settings, { ...draft, set }, rowOf(settings, id)).value ? set : { ...set, [id]: value } };
}

/** Choose a profile. What was chosen by hand in this draft stays; the profile that is saved already is no change. */
export const chooseProfile = (settings, draft, profile) => ({ ...draft, all: false, use: [], profile: profile === settings.profile ? null : profile });
/** Give a value that the person chose back to the profile, or every one. */
export const giveBack = (draft, id) => ({ ...draft, use: [...new Set([...draft.use, id])], set: without(draft.set, id) });
export const giveAllBack = (draft) => ({ ...draft, all: true, set: {} });

export const leadsOf = (settings, draft) => (settings.leads.value === 'auto' || draft.auto ? 'auto' : 'you');
export const startAuto = (settings, draft) => ({ ...draft, auto: { slices: settings.auto?.proposed ?? [], stopAfter: '2' } });
export const leaveAuto = (draft) => ({ ...draft, auto: null });
/** Take a slice in or out of the list, in the order in which they are built. */
export function toggle(settings, draft, id) {
  const has = draft.auto.slices.includes(id);
  const next = has ? draft.auto.slices.filter((x) => x !== id) : [...draft.auto.slices, id];
  return { ...draft, auto: { ...draft.auto, slices: settings.auto.slices.map((s) => s.id).filter((x) => next.includes(x)) } };
}
/** Why the list cannot be handed over yet, or null. */
export function autoProblem(settings, draft) {
  if (!draft.auto) return null;
  if (settings.auto?.cannot) return settings.auto.cannot;
  const n = draft.auto.slices.length;
  return n < 2 ? 'Choose at least two slices.' : n > settings.auto.most ? `Choose ${settings.auto.most} slices at most.` : null;
}

const limitOf = (text) => String(text ?? '').trim();
/** Why a limit cannot be kept, or null. */
export function limitProblem(kind, text) {
  const n = Number(limitOf(text));
  if (limitOf(text) === '') return null;
  return kind === 'usd' ? (n > 0 ? null : 'A figure in USD above 0.') : n > 0 && n <= 100 ? null : 'A share from 1 to 100.';
}
/** What keeps the draft from being reviewed, or null. */
export const draftProblem = (settings, draft) => autoProblem(settings, draft) ?? Object.entries((leadsOf(settings, draft) === 'auto' && draft.limits) || {}).map(([kind, text]) => limitProblem(kind, text)).find(Boolean) ?? null;
/** Limits are only for Auto: what was typed and then hidden by going back to You waits, and is not saved. */
export const limitsChanged = (settings, saved, draft) => Boolean(draft.limits) && leadsOf(settings, draft) === 'auto' && Object.keys(NO_LIMITS).some((k) => limitOf(draft.limits[k]) !== limitOf(saved[k]));

/** What `ppc settings` takes, or null when nothing of the project changes. */
export function changesOf(settings, draft) {
  const out = {};
  if (draft.profile || (draft.all && settings.profile)) Object.assign(out, { profile: draft.profile ?? settings.profile }, draft.all ? { all: true } : {}, draft.use.length ? { use: draft.use } : {});
  else if (draft.use.length && settings.profile) Object.assign(out, { profile: settings.profile, use: draft.use });
  const set = Object.fromEntries(Object.entries(draft.set).filter(([id, value]) => rowOf(settings, id) && applies(settings, draft, rowOf(settings, id)) && (rowOf(settings, id).optional || isValue(rowOf(settings, id), value))));
  if (Object.keys(set).length) out.set = set;
  if (Object.keys(draft.texts).length) out.instructions = Object.fromEntries(Object.entries(draft.texts).map(([id, places]) => [id.slice('instructions:'.length), places]));
  if (Object.keys(draft.tools).length) out.tools = Object.fromEntries(Object.entries(draft.tools).map(([id, tools]) => [id.slice('tool:'.length), tools]));
  if (draft.auto) out.auto = { slices: draft.auto.slices.map((id) => ({ id, text: settings.auto.slices.find((s) => s.id === id).text })), stop_after: draft.auto.stopAfter === 'end' ? null : Number(draft.auto.stopAfter) };
  return Object.keys(out).length ? out : null;
}

const limitWords = (l) => [l.five_hour && `${l.five_hour}% of 5 h`, l.seven_day && `${l.seven_day}% of the week`, l.usd && `$${l.usd}`].filter(Boolean).join(', ') || 'None';
/** The changes that are not saved, each with what it was and what it would be. */
export function waiting(settings, draft, savedLimits) {
  const out = settings.settings.filter((s) => applies(settings, draft, s)).map((s) => shown(settings, draft, s.id)).filter((s) => s.changed).map((s) => ({ title: s.kind === 'instructions' ? `${titleOf(settings, s.section)}: ${s.title[0].toLowerCase()}${s.title.slice(1)}` : s.title, from: s.was, to: s.label }));
  if (draft.auto) out.push({ title: 'Who leads', from: 'You', to: `Auto, ${plural(draft.auto.slices.length, 'slice')}` });
  if (limitsChanged(settings, savedLimits, draft)) out.push({ title: 'Limits of Auto', from: limitWords(savedLimits), to: limitWords(draft.limits) });
  // a profile that changes nothing by itself can still be looked at, and saved as the one that is followed
  const name = (id) => settings.profiles[id]?.label ?? 'None';
  if (!out.length && (draft.profile || draft.all || draft.use.length)) out.push({ title: 'Profile', from: name(settings.profile), to: name(draft.profile ?? settings.profile) });
  return out;
}
/** How many changes wait, as the bar at the bottom counts them. */
export const countChanges = (settings, draft, savedLimits) => waiting(settings, draft, savedLimits).length;
/** Whether closing the panel asks first: with changes that are not saved, and once, so that closing again from the question goes. */
export const asksToClose = (settings, draft, savedLimits, screen) => Boolean(settings && !settings.noDesign && screen !== 'leave' && countChanges(settings, draft, savedLimits));
export const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The areas, the ones that this design needs first: `{ used, rest }`. */
export const areasOf = (settings) => {
  const areas = settings.sections.filter((x) => x.area);
  return { used: areas.filter((x) => x.used), rest: areas.filter((x) => !x.used) };
};
export const titleOf = (settings, section) => settings.sections.find((x) => x.id === section)?.title ?? '';

/** An area in one line: what it must meet, whose instructions it follows and what it uses. */
export function areaLine(settings, draft, area) {
  const rows = rowsOf(settings, draft, area);
  const levels = rows.filter((r) => r.brief !== undefined).map((r) => (r.kind === 'text' && !r.value ? 'no command yet' : r.options?.find((o) => o.value === r.value)?.short ?? `${r.brief}${r.label}`));
  const own = rows.some((r) => r.kind === 'instructions' && r.value !== 'default') ? ['your instructions'] : [];
  const tools = [...new Set(rows.flatMap((r) => (r.kind === 'tool' ? r.tools.map((t) => t.name) : [])))];
  const sources = rows.filter((r) => r.kind === 'source' && r.value).map((r) => `${r.id} from ${r.label}`);
  const line = [...levels, ...sources, ...own, ...(tools.length ? [tools.join(', ')] : [])].join(' · ');
  return line ? line.replace(/^your/, 'Your') : rows.some((r) => r.hasDefault) ? "pp-suite's instructions" : 'Nothing chosen yet';
}

/** The lines under "Now". */
export function summary(settings, draft) {
  const tools = new Set(settings.settings.filter((s) => s.kind === 'tool').flatMap((s) => chosenOf(settings, draft, s.id).map(keyOf))).size;
  return [
    { title: 'Work', label: shown(settings, draft, 'parallel').value === 'on' ? 'Several slices at once' : 'One slice at a time' },
    ...['tests', 'security', 'git'].map((id) => ({ title: titleOf(settings, id), label: areaLine(settings, draft, id) })),
    { title: 'Tools', label: tools ? `${tools} chosen` : 'None chosen' },
  ];
}

// ── the instructions of an area ──────────────────────────────────
/** The text of one place, as the draft has it or as it is saved. */
export const writtenOf = (settings, draft, id, place) => draft.texts[id]?.[place] ?? rowOf(settings, id).texts[place] ?? '';
/** Write the text of one place. The same as what is saved is no change. */
export function write(settings, draft, id, place, text) {
  const { [place]: _, ...others } = draft.texts[id] ?? {};
  const mine = text.trim() === (rowOf(settings, id).texts[place] ?? '') ? others : { ...others, [place]: text };
  return { ...draft, texts: Object.keys(mine).length ? { ...draft.texts, [id]: mine } : without(draft.texts, id) };
}
const FOLLOWED = { project: "This project's", personal: 'Yours, in every project' };
/** Instructions as the panel shows them: whose are followed, the project's before the person's, and those before pp-suite's. */
function shownInstructions(settings, draft, row) {
  const value = ['project', 'personal'].find((p) => writtenOf(settings, draft, row.id, p).trim()) ?? 'default';
  const changed = Object.hasOwn(draft.texts, row.id);
  const label = FOLLOWED[value] ?? (row.hasDefault ? "pp-suite's" : 'None yet');
  return { ...row, value, label: changed && value === row.value ? `${label}, changed` : label, changed, was: row.label, yours: false };
}
export function profileWords(settings, draft) {
  const name = draft.profile ?? settings.profile;
  if (!name) return 'No profile yet: each setting was chosen apart, or nobody has chosen it.';
  const own = settings.settings.filter((s) => settings.profiles[name].values[s.id] && shown(settings, draft, s.id).yours).map((s) => s.title);
  return `${settings.profiles[name].about}${own.length ? ` ${own.length === 1 ? 'One setting is' : `${own.length} settings are`} your own: ${own.join(', ')}.` : ''}`;
}

// ── the limits of Auto, which stay on the person's machine ───────
const NAMES = { five_hour: '5-hour window', seven_day: 'week' };
/**
 * Which limit was reached, or null: `{ key, words }`. The key names the list and the window, so that a person who says to go on is not
 * stopped again by the same window.
 */
export function reached(limits, { list, windows, spent }) {
  for (const kind of ['five_hour', 'seven_day']) {
    const most = Number(limitOf(limits[kind]));
    const now = windows.find((w) => w.kind === kind);
    if (most > 0 && now && now.percentUsed >= most) return { key: `${list}:${kind}:${now.resetsAt ?? ''}`, words: `${Math.round(now.percentUsed)}% of the ${NAMES[kind]} is used, and your limit is ${most}%` };
  }
  const usd = Number(limitOf(limits.usd));
  if (usd > 0 && spent >= usd) return { key: `${list}:usd:${usd}`, words: `about $${spent.toFixed(2)} was spent since it began, and your limit is $${usd}` };
  return null;
}
/** What was spent since the list began, counted across chats: a chat that starts again counts from zero. */
export const spentMore = (before, last, now) => before + (last === null ? 0 : now >= last ? now - last : now);
