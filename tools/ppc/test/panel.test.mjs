import test from 'node:test';
import assert from 'node:assert/strict';
import { autoProblem, changesOf, choose, chooseProfile, countChanges, EMPTY, giveAllBack, giveBack, limitProblem, limitsChanged, NO_LIMITS, profileWords, reached, rowsOf, shown, spentMore, startAuto, summary, toggle } from '../../../sdd-pp/mods/pp-settings/hooks/logic.mjs';
import { readSettings } from '../src/settings.mjs';
import { repo } from './helpers.mjs';

// The settings panel (docs/settings-plan.md): what it shows and what it sends, without drawing it. It reads a real project.

const real = (t) => readSettings(repo(t).dir, { home: '', env: {} });
const ids = (rows) => rows.map((r) => r.id);

test('panel: a change is counted, says what it was, and going back takes it out', (t) => {
  const s = real(t);
  let d = choose(s, EMPTY, 'security', 'strict');
  assert.deepEqual([shown(s, d, 'security').label, shown(s, d, 'security').was, shown(s, d, 'security').changed], ['Strict', 'Basic', true]);
  assert.equal(countChanges(s, d, NO_LIMITS), 1);
  assert.deepEqual(changesOf(s, d), { set: { security: 'strict' } });
  d = choose(s, d, 'security', 'basic');
  assert.equal(changesOf(s, d), null);
  assert.equal(countChanges(s, d, NO_LIMITS), 0);
});

test('panel: a profile shows its values at once and keeps what is the person\'s', (t) => {
  const s = real(t);
  // the example decided every standard by hand, so a profile alone changes nothing it shows
  let d = chooseProfile(s, EMPTY, 'strict');
  assert.equal(shown(s, d, 'security').label, 'Basic');
  assert.ok(countChanges(s, d, NO_LIMITS) > 0, 'it can still be reviewed');
  assert.match(profileWords(s, d), /your own: /);
  d = giveBack(d, 'security');
  assert.equal(shown(s, d, 'security').label, 'Strict');
  assert.deepEqual(changesOf(s, d), { profile: 'strict', use: ['security'] });
  d = giveAllBack(d);
  assert.equal(shown(s, d, 'code-review').label, 'Full');
  assert.deepEqual(changesOf(s, d).all, true);
});

test('panel: a value picked beside a profile is sent apart, and one the profile has is not', (t) => {
  const s = real(t);
  const d = giveAllBack(chooseProfile(s, EMPTY, 'strict'));
  assert.deepEqual(changesOf(s, choose(s, d, 'security', 'basic')).set, { security: 'basic' });
  assert.equal(changesOf(s, choose(s, d, 'security', 'strict')).set, undefined);
});

test('panel: what another setting turns off is neither shown nor sent', (t) => {
  const s = real(t);
  assert.ok(!ids(rowsOf(s, EMPTY, 'work')).includes('opens'));
  let d = choose(s, EMPTY, 'parallel', 'on');
  assert.ok(ids(rowsOf(s, d, 'work')).includes('opens') && !ids(rowsOf(s, d, 'work')).includes('chats'));
  d = choose(s, choose(s, d, 'opens', 'pp-suite'), 'chats', '3');
  assert.deepEqual(changesOf(s, d).set, { parallel: 'on', opens: 'pp-suite', chats: '3' });
  assert.equal(changesOf(s, choose(s, d, 'parallel', 'off')), null);
});

test('panel: a field that was emptied is no change', (t) => {
  const s = real(t);
  const d = choose(s, choose(s, EMPTY, 'test', 'npm run all'), 'test', '');
  assert.equal(shown(s, d, 'test').label, 'Not set');
  assert.equal(countChanges(s, d, NO_LIMITS), 0);
  assert.equal(changesOf(s, d), null);
});

test('panel: the overview has a line for each section, and every row has words', (t) => {
  const s = real(t);
  assert.equal(summary(s, EMPTY).length, 5);
  for (const line of summary(s, EMPTY)) assert.ok(line.label);
  for (const section of s.sections) for (const row of rowsOf(s, EMPTY, section.id)) assert.ok(row.title && row.label, row.id);
});

test('panel: Auto needs from two slices up, in the order they are built', () => {
  const s = { leads: { value: 'you' }, settings: [], auto: { most: 3, proposed: ['SL-1', 'SL-2'], slices: ['SL-1', 'SL-2', 'SL-3', 'SL-4'].map((id) => ({ id, title: id, text: `t${id}` })) } };
  let d = startAuto(s, EMPTY);
  assert.equal(autoProblem(s, d), null);
  d = toggle(s, toggle(s, d, 'SL-1'), 'SL-4');
  assert.deepEqual(d.auto.slices, ['SL-2', 'SL-4']);
  assert.deepEqual(toggle(s, d, 'SL-1').auto.slices, ['SL-1', 'SL-2', 'SL-4']);
  assert.deepEqual(changesOf(s, d).auto, { slices: [{ id: 'SL-2', text: 'tSL-2' }, { id: 'SL-4', text: 'tSL-4' }], stop_after: 2 });
  assert.match(autoProblem(s, toggle(s, d, 'SL-4')), /at least two/);
  assert.match(autoProblem(s, toggle(s, toggle(s, d, 'SL-1'), 'SL-3')), /at most/);
  assert.match(autoProblem({ ...s, auto: { ...s.auto, cannot: 'a list is under way' } }, d), /under way/);
});

test('panel: a limit is a share or dollars, and empty means none', () => {
  for (const ok of ['', '1', '80', '100']) assert.equal(limitProblem('five_hour', ok), null, ok);
  for (const bad of ['0', '101', '-3', 'many']) assert.ok(limitProblem('seven_day', bad), bad);
  assert.equal(limitProblem('usd', '12.5'), null);
  assert.ok(limitProblem('usd', '0'));
  assert.equal(limitsChanged(NO_LIMITS, { ...EMPTY, limits: { ...NO_LIMITS } }), false);
  assert.equal(limitsChanged(NO_LIMITS, { ...EMPTY, limits: { ...NO_LIMITS, usd: '5' } }), true);
});

test('panel: a limit is reached once for each window', () => {
  const windows = [{ kind: 'five_hour', percentUsed: 80, resetsAt: 'noon' }, { kind: 'seven_day', percentUsed: 81, resetsAt: 'sunday' }];
  const at = (limits, more = {}) => reached({ ...NO_LIMITS, ...limits }, { list: 'DEL-001', windows, spent: 4, ...more });
  assert.equal(at({}), null);
  assert.equal(at({ five_hour: '81' }), null);
  assert.equal(at({ five_hour: '80' }).key, 'DEL-001:five_hour:noon');
  assert.equal(at({ seven_day: '50' }).key, 'DEL-001:seven_day:sunday');
  assert.equal(at({ five_hour: '50' }, { windows: [] }), null, 'nothing is known yet');
  assert.match(at({ usd: '4' }).words, /\$4/);
  assert.equal(at({ usd: '5' }), null);
});

test('panel: what was spent counts from the start of the list, across chats', () => {
  let spent = spentMore(0, null, 7); // the chat had spent 7 before the list
  assert.equal(spent, 0);
  spent = spentMore(spent, 7, 9);
  assert.equal(spent, 2);
  assert.equal(spentMore(spent, 9, 1), 3, 'a new chat starts from zero');
});
