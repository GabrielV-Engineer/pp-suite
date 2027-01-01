// `ppc delegate`: what writes `.sddpp/autonomy.yaml` (docs/autonomy-plan.md). Handing a list over, going on after a stop and asking to be offered
// it are a person's; stopping, holding and no longer being offered it take permission away, so anyone may run those.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { AUTONOMY_FILE, cannotHere, choose, covers, DAYS, dayAfter, MOST, seenOf, situation, textOf, todayOf, undecided } from './autonomy.mjs';
import { approveDebt, editFrontmatter, ensureValid, inTurn, LifecycleError, loadValid, transact } from './lifecycle.mjs';
import { paceFolder } from './pace.mjs';

const fail = (message) => {
  throw new LifecycleError(message);
};
export const whole = (value, name, most) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > most) fail(`--${name}: a whole number from 1 to ${most}`);
  return n;
};
const byName = (by) => (by?.trim() ? by.trim() : fail('--by <name> is required (or set git config user.name): a person decides this'));
const dataOf = (model) => model.autonomy?.data ?? { offer: false, lists: [] };
const save = (root, data) => writeFileSync(join(root, AUTONOMY_FILE), stringify(data, { lineWidth: 0 }));
const here = (root) => {
  if (paceFolder(root) !== root) fail(`it is changed in the main folder of the project: ${paceFolder(root)}`);
};

/** The slices of a list that may be handed over, in the order they are built, or a refusal. */
export function goodList(root, model, ids) {
  const problem = cannotHere(root, model);
  if (problem) fail(problem);
  if (new Set(ids).size !== ids.length) fail('a slice is named twice');
  if (ids.length < 2 || ids.length > MOST) fail(`name from 2 to ${MOST} slices`);
  const unknown = ids.find((id) => !model.slices.some((s) => s.data.id === id));
  if (unknown) fail(`unknown slice ${unknown}`);
  const { go, out } = choose(model, ids);
  if (out.length) fail(`not all of these can go without asking:\n${out.map((o) => `  ${o.id} "${o.title}": ${o.why}`).join('\n')}`);
  return go;
}

/** HUMAN ONLY: these slices may start without another approval, until the list ends. */
export const handOver = (root, ids, options) => {
  here(root);
  return inTurn(root, () => addList(root, ids, options));
};

/** The same, for who has the turn already: `ppc settings` saves a list with the other settings, or nothing. */
export function addList(root, ids, { by, stopAfter, noStop, days, seen } = {}) {
  const today = todayOf();
  const name = byName(by);
  if (stopAfter !== undefined && noStop) fail('--stop-after or --no-stop: one or the other');
  if (stopAfter === undefined && !noStop) fail('say how often it stops for you to look: --stop-after <n>, or --no-stop');
  const stop = noStop ? undefined : whole(stopAfter, 'stop-after', 1000);
  const lasts = days === undefined ? DAYS : whole(days, 'days', 30);
  const model = loadValid(root);
  const go = goodList(root, model, ids);
  if (seen !== undefined && seen !== seenOf(go)) fail('a slice changed since you were asked: ask again (ppc ask delegate), to hand over what you read');
  const data = dataOf(model);
  const number = Math.max(0, ...data.lists.map((l) => Number(l.id.slice(4)))) + 1;
  const list = {
    id: `DEL-${String(number).padStart(3, '0')}`,
    slices: go.map((e) => ({ id: e.data.id, text: textOf(e) })),
    ...(stop ? { stop_after: stop } : {}),
    until: dayAfter(today, lasts),
    decided_by: name,
    decided_on: today,
  };
  save(root, { ...data, lists: [...data.lists, list] });
  ensureValid(root);
  return { ...situation(loadValid(root)), until: list.until };
}

function change(root, edit) {
  return inTurn(root, () => {
    const model = loadValid(root);
    const now = situation(model);
    const list = (now && now.state !== 'ended' && model.autonomy.data.lists.at(-1)) || fail('nothing is being built without asking you; there is no list to change');
    const data = dataOf(model);
    const { list: next, ...more } = edit(list, now, model);
    save(root, { ...data, lists: [...data.lists.slice(0, -1), next] });
    ensureValid(root);
    return { ...(situation(loadValid(root)) ?? { state: 'off', line: 'From here on you are asked before each slice again.' }), ...more };
  });
}

/** Anyone, from the folder of any slice: nothing more starts without being asked, in any of them. The slices under way go on. */
export const turnOff = (root) => change(paceFolder(root), (list) => ({ list: { ...list, stopped_on: todayOf() } }));
/** Anyone: the person said that something is wrong. */
export const hold = (root) => change(paceFolder(root), (list) => ({ list: { ...list, held_on: todayOf() } }));
/** Anyone: a limit of use that the person set was reached (the settings panel watches it). The slice under way is finished. */
export const pause = (root) => change(paceFolder(root), (list) => ({ list: { ...list, paused_on: todayOf() } }));

/** HUMAN ONLY: they looked at these, which have to be all that wait, and it goes on. */
export function goOn(root, ids, { by } = {}) {
  const name = byName(by);
  here(root);
  return change(root, (list, now, model) => {
    const waiting = now.waiting.map((s) => s.id);
    const missing = waiting.filter((id) => !ids.includes(id));
    if (missing.length) fail(`${missing.join(', ')} also ${missing.length === 1 ? 'waits' : 'wait'} for you to look: ask again (ppc ask delegate)`);
    const extra = ids.find((id) => !waiting.includes(id));
    if (extra) fail(`${extra} does not wait for a look`);
    const look = (folder, file) => editFrontmatter(folder, file, (doc) => {
      doc.set('glanced_by', name);
      doc.set('glanced_on', todayOf());
      doc.delete('glance_skipped');
    });
    // one that is not joined yet is recorded in its own folder: written here, the join would conflict
    const apart = now.waiting.filter((s) => s.folder);
    for (const { id, folder } of apart) {
      transact(folder, () => {
        look(folder, loadValid(folder).slices.find((s) => s.data.id === id).file);
        ensureValid(folder);
      });
    }
    for (const { id } of now.waiting.filter((s) => !s.folder)) look(root, model.slices.find((s) => s.data.id === id).file);
    const { held_on: _, paused_on: __, ...rest } = list;
    return { list: rest, ...(apart.length ? { commit: `the look at ${apart.map((s) => `${s.id} is recorded in ${s.folder}: commit it there, as chore(${s.id}): record the look`).join('; ')}. ppc parallel run commits it by itself` } : {}) };
  });
}

/** Being offered it is a person's choice; no longer being offered it is anyone's to write. */
export function setOffer(root, value, { by } = {}) {
  if (!['on', 'off'].includes(value)) fail('--offer on, or --offer off');
  return transact(root, () => {
    here(root);
    const model = loadValid(root);
    const on = value === 'on';
    const { offer_set_by: _, offer, ...data } = dataOf(model);
    if (offer !== on || on) save(root, { offer: on, ...(on ? { offer_set_by: byName(by) } : {}), ...data });
    ensureValid(root);
    return { offer: on };
  });
}

/** Writing small debt down without asking: turning it on is a person's; turning it off, so that all debt is asked, is anyone's. */
export function setSmallDebt(root, value, { by } = {}) {
  if (!['on', 'off'].includes(value)) fail('--small-debt on, or --small-debt off');
  return transact(root, () => {
    here(root);
    if (value === 'on') byName(by);
    const { lists, small_debt: before = true, ...data } = dataOf(loadValid(root));
    if (before !== (value === 'on')) save(root, { ...data, ...(value === 'off' ? { small_debt: false } : {}), lists });
    ensureValid(root);
    return { small_debt: value === 'on' };
  });
}

/** HUMAN ONLY: what they decide on the small debt that a list wrote down. Without `payIn` it stays open, now by their decision. */
export function settleSmallDebt(root, ids, { by, payIn } = {}) {
  return transact(root, () => {
    const name = byName(by);
    if (!ids.length) fail('say which debt: --keep-debt <id>..., or --pay-debt <slice> <id>... (ppc ask small-debt)');
    const waiting = new Set(undecided(loadValid(root)).map((e) => e.id));
    const other = ids.find((id) => !waiting.has(id));
    if (other) fail(`${other} is not small debt that was written down and waits for a decision`);
    for (const id of new Set(ids)) approveDebt(root, id, { by: name, payIn });
    return { debt: [...new Set(ids)], ...(payIn ? { slice: payIn } : { status: 'open' }) };
  });
}

export { covers };
