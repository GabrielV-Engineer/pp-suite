// Building several slices in a row without asking before each one (docs/autonomy-plan.md). A person hands over a closed list, once, in
// `.sddpp/autonomy.yaml`; `ppc start` then starts the slices of that list without another approval, while what they approved still holds. This
// file decides what a list covers and writes the words the person reads. It reads; delegate.mjs writes.

import { createHash } from 'node:crypto';
import { lookAt } from './glance.mjs';
import { loadProject } from './load.mjs';
import { CHATS, paceFolder, readPace } from './pace.mjs';
import { modeOf, payProblem, redrawFirst, riskOf, screenApproved } from './policy.mjs';
import { howJoined } from './standards.mjs';
import { slicesElsewhere } from './worktrees.mjs';

export const AUTONOMY_FILE = '.sddpp/autonomy.yaml';
export const MOST = 10;
const PROPOSED = 5; // what is proposed when the person names no slice
export const DAYS = 7;
const WORK = ['skeleton', 'feature', 'fix'];

export const dayAfter = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
export const todayOf = () => new Date().toISOString().slice(0, 10);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const wait = (n) => `${n} ${n === 1 ? 'waits' : 'wait'}`;

// what `ppc` writes in a slice: it moves with the work, and is not what the person read
const WRITTEN = new Set(['status', 'blueprint_revision', 'reread_by', 'reread_on', 'reread_revision', 'approved_by', 'approved_under', 'phase', 'started_at', 'audit', 'closed_on', 'glanced_by', 'glanced_on', 'glance_skipped']);
export const textOf = (entry) => createHash('sha256')
  .update(JSON.stringify([Object.entries(entry.data).filter(([k]) => !WRITTEN.has(k)).sort(([a], [b]) => (a < b ? -1 : 1)), (entry.body ?? '').trim()])).digest('hex');
/** One mark for all the texts of a question: the command of its options carries it, so what is handed over is what was shown. */
export const seenOf = (entries) => createHash('sha256').update(entries.map(textOf).join('\n')).digest('hex').slice(0, 12);

const entryOf = (model, id) => model.slices.find((s) => s.data.id === id);
const debts = (model) => model.debt.flatMap((d) => d.data.entries);

/** The small debt that a list wrote down and nobody has decided on yet. */
export const undecided = (model) => debts(model).filter((e) => e.status === 'open' && e.settled_by_rule);

/** The same, when it is time to ask: once the list is not building, and in the main folder, where what every slice left comes together. */
export function toSettle(model) {
  const found = undecided(model);
  return found.length && home(model) === model && situation(model)?.state !== 'building' ? found : [];
}

/** Whether the list writes this debt down without asking. What is about security, not small, or of another origin is always asked. */
export function writesDown(model, slice, entry, today) {
  const { main, list } = standing(model, today);
  return Boolean(list) && list.id === slice.approved_under && !list.held_on && main.autonomy.data.small_debt !== false
    && entry.status === 'proposed' && small(entry) && entry.origin?.type === 'slice' && entry.origin.ref === slice.id
    && !model.slices.some((s) => (s.data.pays ?? []).includes(entry.id));
}
export const small = (entry) => entry.cost_of_delay?.level === 'low' && entry.kind !== 'security';

/**
 * The project in the main folder. Its file is the one that counts, committed or not: the branch of a slice cannot give itself permission, and
 * stopping counts in every folder at once.
 */
function home(model) {
  const main = model.root ? paceFolder(model.root) : model.root;
  return main === model.root ? model : loadProject(main);
}

/** The slices of a list as they are now, wherever each one is: joined, or in progress or closed in a folder of its own. */
function everywhere(main, slices) {
  const away = main.root ? slicesElsewhere(main.root) : new Map();
  return slices.flatMap(({ id }) => {
    const own = entryOf(main, id);
    const there = away.get(id);
    if (own?.data.status !== 'done' && ['in_progress', 'done'].includes(there?.status)) {
      const model = loadProject(there.folder);
      const entry = entryOf(model, id);
      if (entry) return [{ ...entry, model, folder: there.folder }];
    }
    return own ? [{ ...own, model: main, ...(there?.status === 'prepared' ? { prepared: true } : {}) }] : [];
  });
}

/** { main, last, list, all }: the last list, `list` when it is in force (not stopped, not past its date, something left), and its slices. */
function standing(model, today = todayOf()) {
  const none = { last: null, list: null, all: [] };
  if (!model.autonomy) return none;
  const main = home(model);
  const last = main.autonomy?.data?.lists?.at?.(-1);
  if (!last || last.stopped_on) return { ...none, main, last: last ?? null };
  const all = everywhere(main, last.slices);
  const over = String(last.until) < today || all.every((e) => ['done', 'dropped'].includes(e.data.status));
  return { main, last, list: over ? null : last, all };
}

/** The list that is in force, or null. */
export const listInForce = (model, today) => standing(model, today).list;
/** The ids of the slices of the list in force, or null without one. */
export function listed(model) {
  const { list } = standing(model);
  return list && new Set(list.slices.map((s) => s.id));
}

/** Why a slice cannot start without the person reading it alone, or null. `among`: the slices that are built before it. `main`: the main folder. */
function notAlone(model, entry, among = [], main = model) {
  const s = entry.data;
  if (s.status !== 'planned') return s.status === 'ready' ? 'it is already approved' : `it is ${s.status.replace('_', ' ')}`;
  if (s.risk) return `it is high risk (${riskOf(s)}), and you choose the cycle it follows when you approve it`;
  if (s.type === 'spike') return 'it is an experiment, which ends in a decision of yours';
  const unfinished = (s.depends_on ?? []).filter((d) => entryOf(model, d)?.data.status !== 'done' && !among.includes(d));
  if (unfinished.length) return `it waits for ${unfinished.join(', ')}`;
  const budget = model.blueprint?.data.budgets?.max_slice_production_lines;
  if (budget !== undefined && s.estimate?.production_lines > budget) return `it is estimated over the size limit (${s.estimate.production_lines} of ${budget} lines)`;
  if (s.blueprint_revision < model.blueprint?.data.revision) return 'the design changed after it was planned, and you have not said that it still fits';
  const screens = (model.ui?.data?.screens ?? []).filter((x) => (s.screens ?? []).includes(x.id));
  if (screens.some((x) => !screenApproved(model, x))) return 'it builds a screen whose mockup you have not approved';
  if (redrawFirst(model, s).length) return 'it builds a screen whose mockup has to be drawn again';
  const change = model.changeRequests.map((c) => c.data).find((c) => c.raised_by === s.id && ['open', 'accepted'].includes(c.status));
  if (change) return `it waits for a design change (${change.id})`;
  // a folder has the debt as it was when it was made: what the main folder says of it now is what the person decided
  const known = new Map([...debts(model), ...debts(main)].map((e) => [e.id, e]));
  const owed = [...known.values()].find((e) => ['open', 'proposed'].includes(e.status) && ['medium', 'high'].includes(e.cost_of_delay?.level) && !payProblem(s, e));
  if (owed) return `there is debt that matters where it works (${owed.id} "${owed.title}"), to decide with it`;
  return null;
}

/** The closed slices of the list that the person has not looked at. Saying "I will not look" is not looking. */
const unseen = ({ last, all }) => all.filter(({ data: s }) => s.status === 'done' && s.approved_under === last.id && (!s.glanced_by || s.glance_skipped));
const building = ({ all }) => all.filter((e) => e.data.status === 'in_progress').length;

/** Why nothing of the list may start now, or null. */
function stopped(at) {
  if (at.list.held_on) return 'the person said that something is wrong';
  if (at.list.paused_on) return 'the limit of use that the person set was reached';
  const waiting = unseen(at);
  const serious = waiting.flatMap(({ data: s }) => (s.audit?.look_first ?? []).map((why) => `"${s.title}" was built and ${why}`));
  if (serious.length) return serious.join('; ');
  const under = building(at);
  if (at.list.stop_after && waiting.length + under >= at.list.stop_after) return waiting.length ? `${wait(waiting.length)} for the person to look` : 'another one is being built';
  return null;
}

/** How many more slices of the list may start before it stops. */
export function room(model) {
  const at = standing(model);
  if (!at.list || stopped(at)) return 0;
  return at.list.stop_after ? at.list.stop_after - unseen(at).length - building(at) : Infinity;
}

/** Whether `ppc start` may start this slice without another approval: { list }, or { why }, with `stopped` when it only waits for a look. Neither when no list has it. */
export function covers(model, id, today) {
  const at = standing(model, today);
  const own = at.list?.slices.find((s) => s.id === id);
  const entry = entryOf(model, id);
  if (!own || !entry) return {};
  const asked = (textOf(entry) !== own.text && 'its text changed after the person approved it') || notAlone(model, entry, [], at.main)
    || (entry.data.blueprint_revision < at.main.blueprint?.data.revision && 'the design changed in the main folder after it was planned');
  if (asked) return { why: asked };
  const why = stopped(at);
  return why ? { why, stopped: true } : { list: at.list };
}

/** Said in the question of a slice that the list has and does not cover; '' for any other. */
export function leftOutWords(model, id) {
  const { why, stopped: waits } = model.root ? covers(model, id) : {};
  return why && !waits ? ` It was in your list, but ${why}.` : '';
}

/** The same for the folder of one slice: `next` when it starts there without asking, and the `main` folder when it waits for a look, which is given there. */
export function situationOf(model, id) {
  const now = situation(model);
  if (!now || now.state === 'ended' || !standing(model).list?.slices.some((s) => s.id === id)) return null;
  const { next: _, left_out: __, why: ___, ...rest } = now;
  const s = entryOf(model, id).data;
  if (s.status !== 'planned') return { ...rest, state: 'building' };
  const { list, why, stopped: waits } = covers(model, id);
  if (waits) return { ...rest, state: 'stopped', why, main: paceFolder(model.root) };
  return { ...rest, state: 'building', ...(list ? { next: id } : { left_out: [{ id, title: s.title, why }] }) };
}

/** Where the list stands, for `ppc next` and `ppc delegate`: null when there is nothing to say. */
export function situation(model, today = todayOf()) {
  const at = standing(model, today);
  const { main, last, all } = at;
  if (!last || last.stopped_on) return null;
  const done = all.filter((e) => e.data.status === 'done');
  const waiting = unseen(at).map(({ data: s, folder }) => ({ id: s.id, title: s.title, ...(folder ? { folder } : {}) }));
  const noted = undecided(main).filter((e) => e.settled_by_rule === last.id).map((e) => ({ id: e.id, title: e.title }));
  const base = { id: last.id, done: done.length, total: last.slices.length, waiting, ...(noted.length ? { noted } : {}) };
  const written = count(noted.length, 'small debt');
  if (!at.list) {
    // said for a day, at the end: after that it is history
    const over = all.every((e) => ['done', 'dropped'].includes(e.data.status));
    const day = over ? done.map((e) => String(e.data.closed_on)).sort().at(-1) : String(last.until);
    if (!day || day < dayAfter(today, over ? -1 : -2)) return null;
    const built = over ? `The ${count(done.length, 'slice is', 'slices are')} built.` : `The date came with ${done.length} of ${last.slices.length} built.`;
    return { ...base, state: 'ended', line: `${built}${waiting.length ? ` ${wait(waiting.length)} for you to look.` : ''}${noted.length ? ` ${written} ${noted.length === 1 ? 'was' : 'were'} written down without asking you.` : ''} Nothing was deployed. From here on you are asked before each slice again.` };
  }
  const why = stopped(at);
  const under = building(at) > 0;
  const left_out = [];
  let next = null;
  for (const e of all.filter((x) => x.data.status === 'planned' && !x.prepared)) {
    const own = last.slices.find((x) => x.id === e.data.id);
    const reason = textOf(e) !== own.text ? 'its text changed after the person approved it' : notAlone(main, e);
    const later = (e.data.depends_on ?? []).some((d) => entryOf(main, d)?.data.status !== 'done' && last.slices.some((x) => x.id === d));
    if (reason && !later) left_out.push({ id: e.data.id, title: e.data.title, why: reason });
    else if (!reason && !next) next = e.data.id;
  }
  const rule = last.stop_after ? `I stop when ${last.stop_after} ${last.stop_after === 1 ? 'waits' : 'wait'} for you to look` : 'I do not stop until the end';
  return {
    ...base,
    state: why && !under ? 'stopped' : 'building',
    ...(why && !under ? { why } : next ? { next } : {}),
    ...(left_out.length ? { left_out } : {}),
    line: `Building without asking you: ${done.length} of ${last.slices.length} done${waiting.length ? ` · ${wait(waiting.length)} for you to look` : ''}${noted.length ? ` · ${written} written down` : ''} · ${why && !under ? 'stopped' : rule}`,
  };
}

/** The slices that can go together, in the order they are built, and the rest of the ones named with the reason. */
export function choose(model, ids = [], most = ids.length > 1 ? MOST : PROPOSED) {
  const taken = slicesElsewhere(model.root);
  const problem = (e, among) => (taken.has(e.data.id) ? `it has a folder of its own (${taken.get(e.data.id).folder})` : notAlone(model, e, among));
  const named = ids.length > 1;
  const all = [...model.slices].sort((a, b) => a.data.id.localeCompare(b.data.id));
  const first = ids.length === 1 ? all.filter((e) => e.data.id === ids[0]) : [];
  let left = named ? ids.map((id) => entryOf(model, id)) : [...first, ...all.filter((e) => e.data.id !== ids[0])];
  const go = [];
  for (let moved = true; moved && go.length < most;) {
    const e = left.find((x) => !problem(x, go.map((g) => g.data.id)));
    moved = Boolean(e);
    if (e) {
      go.push(e);
      left = left.filter((x) => x !== e);
    }
  }
  const out = (named ? left : first.filter((e) => !go.includes(e))).map((e) => ({ id: e.data.id, title: e.data.title, why: problem(e, go.map((g) => g.data.id)) ?? `a list has ${MOST} at most` }));
  return { go, out };
}

/** Why no list can be handed over here at all, or null. */
export function cannotHere(root, model) {
  if (paceFolder(root) !== root) return `it is done from the main folder of the project: ${paceFolder(root)}`;
  const { list, all } = standing(model);
  return list ? `a list is already under way (${all.filter((e) => e.data.status === 'done').length} of ${list.slices.length} built). To end it: ppc delegate --off` : null;
}

const titled = (items) => items.map((e, i) => `${i + 1}. ${e.data.title} (${e.data.id})`);

function explain(model, go, out, { until }) {
  const pace = model.root ? readPace(model.root) : {};
  const automatic = pace.pace === 'automatic' ? pace : null;
  const noting = model.autonomy?.data?.small_debt !== false;
  const strict = go.filter((e) => WORK.includes(e.data.type) && modeOf(model.blueprint?.data, e.data) === 'strict');
  return [
    `Build ${count(go.length, 'slice')} in a row, almost without supervision`,
    ...titled(go),
    ...(out.length ? ['', 'Not these:', ...out.map((o) => `- ${o.title} (${o.id}): ${o.why}`)] : []),
    '',
    `Without asking you: start each one, write its tests and code, review it and close it.${noting ? ' Small debt is written down, and you see it at the end.' : ''}`,
    `Still asking you: design changes, new screens, size exceptions and ${noting ? 'debt that matters or is about security' : 'all debt'}.${strict.length ? ` And you still approve the tests of ${strict.length === go.length ? 'each one' : strict.map((e) => e.data.id).join(', ')} before its code is written.` : ''}`,
    'It also stops for you to look when one is closed with new dependencies, failing tests, console errors or debt that matters.',
    `Never: deploy, or merge a pull request.${['request', 'squash'].includes(howJoined(model.standards?.data?.standards)) ? ' This project joins each slice with one, so it also waits for you to merge each.' : ''}`,
    ...(automatic ? [`This project launches the chats by itself: up to ${count(automatic.chats ?? CHATS, 'chat')} at once, and ${automatic.cost ? `a run spends ${automatic.cost} USD at most` : 'you are asked how much a run may spend before the first one'}. Each slice is joined on this machine when its tests pass.`] : []),
    'The risk: if the first one is wrong, the next ones can be built on top before you see it. That is why you choose how often it stops.',
    `It ends when all are closed, or after ${until}. To stop before, say "stop".`,
  ].join('\n');
}

const option = (words, command, description) => ({ label: `${words} — ${command}`, description });

/** The question that hands a list over, with the explanation to give first; { problem } when there is nothing to hand over. */
export function askList(root, model, ids, { stopAfter, days = DAYS } = {}) {
  const problem = cannotHere(root, model);
  if (problem) return { problem };
  const unknown = ids.find((id) => !entryOf(model, id));
  if (unknown) return { problem: `unknown slice ${unknown}` };
  const { go, out } = choose(model, ids);
  if (go.length < 2) {
    const rest = out.length ? out : choose(model, model.slices.filter((s) => s.data.status === 'planned').map((s) => s.data.id)).out.slice(0, MOST);
    return { problem: `there are not two slices that can go together${rest.length ? `:\n${rest.map((o) => `  ${o.id} "${o.title}": ${o.why}`).join('\n')}` : ''}` };
  }
  const n = go.length;
  const names = go.map((e) => e.data.id).join(' ');
  const tail = `${days === DAYS ? '' : ` --days ${days}`} --seen ${seenOf(go)}`;
  const stop = (k) => (k === 1
    ? option('Yes, and stop after each one', `ppc delegate ${names} --stop-after 1${tail}`, 'You look at it before the next one starts')
    : option(`Yes, and stop when ${k} wait for you to look`, `ppc delegate ${names} --stop-after ${k}${tail}`, `Fewer interruptions; ${k} can be built before you see them`));
  const free = option('Yes, without stopping until the end', `ppc delegate ${names} --no-stop${tail}`, `All ${n} can be built before you look at any: if the first goes wrong, the rest are built on it`);
  const last = model.autonomy?.data?.lists?.at?.(-1);
  const usual = stopAfter ?? last?.stop_after;
  // the number they named, or the one of the last time, goes first; the panel holds four options
  const ways = [...(usual && usual > 2 ? [stop(usual), stop(1)] : usual === 2 ? [stop(2), stop(1)] : [stop(1), stop(2)])];
  const options = last && !usual ? [free, ...ways] : [...ways, free];
  return {
    explain: explain(model, go, out, { until: dayAfter(todayOf(), days) }),
    questions: [{
      question: `Build these ${n} slices without asking you before each one?`,
      header: 'Slices',
      multiSelect: false,
      options: [...options, { label: 'No, keep asking me', description: 'Everything stays as it is now' }],
    }],
  };
}

/** The question when it stopped: what to look at, and whether to go on. */
export function askStop(model) {
  const now = situation(model);
  if (now?.state !== 'stopped') return null;
  const at = standing(model);
  const list = at.list;
  const found = unseen(at);
  const shown = found.map((e) => e.data);
  const what = shown.map((s) => `${s.title} (${s.id})`).join('; ');
  return {
    explain: shown.length ? found.flatMap(({ data: s, model: where, folder }) => [`${s.title} (${s.id})${folder ? `, not joined yet: it is in ${folder}` : ''}`, ...lookAt(where, s).map((l) => `  - ${l}`), '']).join('\n').trimEnd() : 'You have looked at all that is built.',
    questions: [{
      question: list.held_on
        ? `You said that something is wrong, so nothing more is built.${what ? ` Not looked at yet: ${what}.` : ''} Go on with the rest?`
        : list.paused_on
          ? `I stopped because the limit of use that you set was reached.${what ? ` Not looked at yet: ${what}.` : ''} Go on with the rest?`
          : `I stopped so that you can look at ${count(shown.length, 'slice')}: ${what}.${shown.some((s) => s.audit?.look_first?.length) ? ` Look at this first: ${now.why}.` : ''} Go on?`,
      header: 'Look',
      multiSelect: false,
      options: [
        option('I looked, go on', `ppc delegate --go-on${shown.map((s) => ` ${s.id}`).join('')}`, `Recorded that you looked, and the next one starts`),
        option('Something is wrong', 'ppc delegate --hold', 'Nothing more is built until we decide how to fix it'),
        option('Stop', 'ppc delegate --off', 'Go back to asking me about every slice'),
      ],
    }],
  };
}

/** One question for all the small debt that was written down without asking; null when there is none. */
export function askSmallDebt(model) {
  const all = undecided(model);
  if (!all.length) return null;
  const ids = (entries) => entries.map((e) => e.id).join(' ');
  const inList = new Set(listInForce(model)?.slices.map((s) => s.id));
  // the planned slice that can pay the most of it; adding it changes the text of a slice, which takes it out of the list
  const [payer] = model.slices.map((s) => s.data).filter((s) => s.status === 'planned')
    .map((s) => ({ s, pays: all.filter((e) => !payProblem(s, e)) })).filter((x) => x.pays.length)
    .sort((a, b) => b.pays.length - a.pays.length || inList.has(a.s.id) - inList.has(b.s.id) || a.s.id.localeCompare(b.s.id));
  const one = all.length === 1;
  const which = payer && (payer.pays.length === all.length ? (one ? 'it' : 'them') : `${payer.pays.length} of them`);
  return { questions: [{
    question: `${one ? 'This small debt was' : `These ${all.length} small debts were`} written down without asking you: ${all.map((e) => `${e.title} (${e.id})`).join('; ')}. What do we do with ${one ? 'it' : 'them'}?`,
    header: 'Small debt',
    multiSelect: false,
    options: [
      option(`Leave ${one ? 'it' : 'them'} on the list`, `ppc delegate --keep-debt ${ids(all)}`, 'Open debt, offered again when a slice that touches it waits for your approval'),
      ...(payer ? [option(`Pay ${which} in ${payer.s.id}`, `ppc delegate --pay-debt ${payer.s.id} ${ids(payer.pays)}`, `${payer.s.id} is "${payer.s.title}"; it fixes ${ids(payer.pays).replaceAll(' ', ', ')}.${inList.has(payer.s.id) ? ' You are then asked before it starts, because it changed.' : ''}`)] : []),
      { label: one ? 'Something else' : 'I decide them one by one', description: `I ask you about ${one ? 'it' : 'each one'}: live with it, drop it or keep it` },
      { label: 'Not yet', description: 'Nothing is decided; it waits for you and holds nothing up' },
    ],
  }] };
}

export const askOffer = () => ({ questions: [{
  question: 'When a slice waits for your approval and others could follow it, offer to build them in a row without asking you each time?',
  header: 'Offer',
  multiSelect: false,
  options: [
    option('Yes, offer it', 'ppc delegate --offer on', 'One more option in that same question, never another question; choosing it explains first and starts nothing'),
    { label: 'No', description: 'It is there when you ask for it, and nothing mentions it' },
  ],
}] });

/** The option added to the question that approves a slice, for who asked to be offered it. It carries out nothing. */
export function offerFor(model, id) {
  if (model.autonomy?.data?.offer !== true || !model.root || cannotHere(model.root, model)) return [];
  const { go } = choose(model, [id]);
  if (go.length < 2 || go[0].data.id !== id) return [];
  return [{ label: `Build this one and the next ${go.length - 1} without asking me each time`, description: 'First I explain how it would go; nothing starts yet' }];
}

export function renderDelegate(now, offer) {
  if (!now || now.state === 'ended') return `${now ? `${now.line}\n` : 'pp-suite asks you before each slice.\n'}To build several in a row without being asked before each one: ppc ask delegate\nOffered when a slice waits for your approval: ${offer ? 'yes (ppc delegate --offer off)' : 'no (ppc ask delegate --offer)'}\n`;
  return [now.line, ...(now.why ? [`Stopped: ${now.why}. To look and decide: ppc ask delegate`] : []), ...(now.left_out ?? []).map((x) => `You are asked about ${x.id} "${x.title}": ${x.why}`), 'To end it: ppc delegate --off', ''].join('\n');
}
