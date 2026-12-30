// What an incident leaves behind (docs/incidents.md, "What is learned"): how long it took to notice, to stop and to fix, from what is on
// record, and one improvement that a person takes or leaves. An improvement is an entry of technical debt whose origin is the incident, so it
// is asked, paid or dropped like the others and there is no document to keep.

import { appendDebt, nextDebtId } from './debtfile.mjs';
import { LifecycleError, ensureValid, loadValid, transact } from './lifecycle.mjs';

const fail = (message) => {
  throw new LifecycleError(message);
};
const MINUTE = 60_000;
/** A lesson is asked for while people remember what happened. */
const WEEK = 7 * 24 * 60 * MINUTE;
const GAPS = { missing: 'Nothing warned of it.', late: 'What warned of it was late.', ignored: 'It was warned of, and nobody acted on it.' };
const LEVELS = ['low', 'medium', 'high'];
const LINE = /^[^\p{Cc}\u2028\u2029]{1,300}$/u;
const PERSONAL = /[^\s@]+@[^\s@]+\.[a-z]{2,}|\b\d{9,}\b|\b[0-9a-f]{24,}\b/i;

/** What an agent writes in the register about something in service: complete, on one line each, and with nothing personal. */
export function checkWords(model, { component, title, cost, why }, { example, refs = [] }) {
  const components = (model.blueprint.data.components ?? []).map((c) => c.id);
  if (!components.includes(component)) fail(`--component is one of ${components.join(', ')}: the one it is about`);
  if (!title || !LINE.test(title) || title.length < 5) fail(`--title says it in one line, for example "${example}"`);
  if (!LEVELS.includes(cost)) fail(`--cost is one of ${LEVELS.join(', ')}: what waiting costs the people who use it`);
  if (!why || why.length < 10 || !LINE.test(why)) fail('--why says in one line why waiting costs that');
  if ([...refs, title, why].some((x) => PERSONAL.test(x))) fail('it seems to hold something personal (an email, a long number or a code), and the register is in git. Write the title and the reason without it; if it is in the ref, the source has to leave it out');
}

const refsOf = (x) => [x.origin.ref, ...(x.origin.also ?? [])];
const lessonOf = (entries, id) => entries.find((x) => x.origin?.type === 'lesson' && x.origin.ref === id);

/** How long each step took, only with what is on record; `how` it stopped. `lastSeen`: the last time a source still lists it, or null. */
function timesOf(entry, fixedAt, past, lastSeen) {
  const began = Date.parse(entry.origin.began);
  if (Number.isNaN(began)) return { minutes: {} };
  const since = (iso) => Math.max(0, Math.round((Date.parse(iso) - began) / MINUTE));
  // going back counts even when the records do not say to which version
  const back = past.backs.find((r) => Date.parse(r.at) >= began && Date.parse(r.at) < Date.parse(fixedAt));
  const stopped = back && !(Date.parse(lastSeen) > Date.parse(back.at)) ? back.at : fixedAt;
  // whoever goes back has noticed, even if it was recorded later
  const noticed = [entry.origin.noticed, back?.at].filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  return {
    minutes: { ...(noticed ? { noticed: since(noticed) } : {}), stopped: since(stopped), fixed: since(fixedAt) },
    how: stopped === back?.at ? 'went back' : 'the fix',
  };
}

/** The incidents that were urgent or came back, with their fix in service for less than a week, that nobody has learned from yet. */
export function toLearn(entries, listed, past, now) {
  const back = new Set(listed.filter((e) => e.state === 'back').map((e) => e.ref));
  const incidents = entries.filter((e) => e.origin?.type === 'incident');
  return incidents.flatMap((e, i) => {
    if (e.status !== 'paid' || lessonOf(entries, e.id) || refsOf(e).some((ref) => back.has(ref))) return [];
    const again = incidents.slice(0, i).some((x) => refsOf(x).some((ref) => refsOf(e).includes(ref)));
    if (e.cost_of_delay.level !== 'high' && !again) return [];
    const fix = past.closed.find((c) => c.slice.id === e.paid_by);
    const live = fix && past.good.find((r) => past.contains(r.commit, fix.sha));
    if (!live || now - Date.parse(live.at) > WEEK) return [];
    return [{ debt: e.id, title: e.title, fixed_by: e.paid_by, ...(again ? { again } : {}), ...timesOf(e, live.at, past, listed.filter((x) => refsOf(e).includes(x.ref) && x.last_seen).map((x) => x.last_seen).sort().at(-1) ?? null) }];
  });
}

/** Writes one improvement as proposed debt. It decides nothing: a person takes it, lives without it or drops it (`ppc ask DEBT-…`). */
export function recordLesson(root, id, { gap, component, title, cost, why, today = new Date().toISOString().slice(0, 10) } = {}) {
  return transact(root, () => {
    const model = loadValid(root);
    const entries = model.debt.flatMap((d) => d.data.entries);
    const incident = entries.find((e) => e.id === id && e.origin?.type === 'incident');
    if (!incident) fail(`${id} is not an incident of the register`);
    if (incident.status === 'proposed') fail(`${id} is not decided yet: ppc ask ${id}`);
    if (incident.status === 'dropped') fail(`${id} was not a fault, by decision: there is nothing to learn from it`);
    const done = lessonOf(entries, id);
    if (done) fail(`${id} already has its improvement: ${done.id} (${done.status}). One is enough: more are a list that nobody follows`);
    if (!Object.hasOwn(GAPS, gap ?? '')) fail(`--gap is one of ${Object.keys(GAPS).join(', ')}: whether what would have warned of it was missing, came late or nobody acted on it`);
    checkWords(model, { component, title, cost, why }, { example: LESSON_EXAMPLE });
    const debt = appendDebt(root, model, {
      id: nextDebtId(root, model, component), component, title, description: `Learned from ${id} ("${incident.title}"). ${GAPS[gap]}`, kind: 'operability',
      origin: { type: 'lesson', ref: id }, created: today, proposed_by: 'ai', cost_of_delay: { level: cost, rationale: why },
      trigger: 'Before the same thing can happen again.', status: 'proposed',
    });
    ensureValid(root);
    return { debt, text: `${debt} proposed, learned from ${id}. Put it to the person: ppc ask ${debt}` };
  });
}
const LESSON_EXAMPLE = 'An alert when paid orders cannot be opened';
