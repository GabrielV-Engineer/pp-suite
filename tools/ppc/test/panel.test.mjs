import test from 'node:test';
import assert from 'node:assert/strict';
import { areaLine, areasOf, asksToClose, autoProblem, changesOf, choiceOf, choose, chooseProfile, countChanges, draftProblem, EMPTY, giveAllBack, giveBack, leaveAuto, limitProblem, limitsChanged, NO_LIMITS, profileWords, reached, rowsOf, shown, spentMore, startAuto, startOf, summary, toggle, toolsOf, waiting, write, writtenOf } from '../../../sdd-pp/mods/pp-settings/hooks/logic.mjs';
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
  assert.equal(limitsChanged({ leads: { value: 'auto' } }, NO_LIMITS, { ...EMPTY, limits: { ...NO_LIMITS } }), false);
  assert.equal(limitsChanged({ leads: { value: 'auto' } }, NO_LIMITS, { ...EMPTY, limits: { ...NO_LIMITS, usd: '5' } }), true);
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

test('panel: what was changed for Auto and is hidden by going back to You is neither counted nor saved', (t) => {
  const s = { ...real(t), leads: { value: 'you' }, auto: { cannot: null, most: 10, proposed: ['SL-1', 'SL-2'], slices: [] } };
  let d = choose(s, startAuto(s, EMPTY), 'small-debt', 'off');
  d = { ...d, limits: { ...NO_LIMITS, usd: 'many' } };
  assert.equal(countChanges(s, d, NO_LIMITS), 3);
  d = leaveAuto(d);
  assert.equal(countChanges(s, d, NO_LIMITS), 0);
  assert.equal(changesOf(s, d), null);
  assert.equal(draftProblem(s, d), null);
});

test('panel: every row that is counted is one the person can see', (t) => {
  const s = real(t);
  let d = EMPTY;
  for (const row of s.settings) if (row.options?.length > 1) d = choose(s, d, row.id, startOf(s, row.id, row.options.find((o) => o.value !== choiceOf(row)).value));
  const seen = s.sections.flatMap((x) => rowsOf(s, d, x.id)).filter((r) => r.changed).length;
  assert.equal(countChanges(s, d, NO_LIMITS), seen);
});

test('panel: a rule of the person and what a standard waits for are one choice of the list each', (t) => {
  const s = real(t);
  const rule = choose(s, EMPTY, 'security', `${startOf(s, 'security', 'custom')}Follow our own guide`);
  assert.deepEqual([choiceOf(shown(s, rule, 'security')), shown(s, rule, 'security').label, shown(s, rule, 'security').text], ['custom', 'Your own rule', 'Follow our own guide']);
  const later = choose(s, EMPTY, 'git', startOf(s, 'git', 'later'));
  assert.match(later.set.git, /^later:/);
  assert.deepEqual([choiceOf(shown(s, later, 'git')), shown(s, later, 'git').label], ['later', 'Later']);
  assert.match(shown(s, later, 'git').text, /asked again/);
});

test('panel: a size limit keeps its unit, and the design is a change like the others', (t) => {
  const s = real(t);
  const d = choose(s, choose(s, EMPTY, 'size-limit', '320'), 'cycle', shown(s, EMPTY, 'cycle').value === 'light' ? 'strict' : 'light');
  assert.equal(shown(s, d, 'size-limit').label, '320 lines');
  assert.equal(countChanges(s, d, NO_LIMITS), 2);
  assert.deepEqual(Object.keys(changesOf(s, d).set).sort(), ['cycle', 'size-limit']);
});

test('panel: the tools are searched by name and description, and None is always first', () => {
  const tool = (value, text) => ({ value: `skill:${value}`, label: value, text, type: 'Skill' });
  const row = { options: [{ value: 'none', label: 'None', text: '' }, tool('polish', 'Type, colour and layout'), tool('neat', 'Smaller code'), tool('design-kit', '')] };
  assert.deepEqual(toolsOf(row, '').tools.length, 3);
  assert.deepEqual(toolsOf(row, 'COLOUR layout').tools.map((o) => o.label), ['polish']);
  assert.deepEqual([toolsOf(row, 'nothing').none.value, toolsOf(row, 'nothing').tools.length], ['none', 0]);
  assert.equal(toolsOf(row, '').isLong, false);
  assert.equal(toolsOf({ options: [row.options[0], ...Array.from({ length: 9 }, (_, i) => tool(`t${i}`, ''))] }, '').isLong, true);
});

test('panel: what is not saved is named, with what it was', (t) => {
  const s = real(t);
  const d = choose(s, choose(s, EMPTY, 'security', 'strict'), 'size-limit', '320');
  assert.deepEqual(waiting(s, d, NO_LIMITS).map((x) => `${x.title}: ${x.from} > ${x.to}`).sort(), ['Security: Basic > Strict', `Size limit of a slice: ${shown(s, EMPTY, 'size-limit').label} > 320 lines`]);
  assert.deepEqual(waiting(s, EMPTY, NO_LIMITS), []);
});

test('panel: closing asks once, and only with something to lose', (t) => {
  const s = real(t);
  const d = choose(s, EMPTY, 'security', 'strict');
  assert.equal(asksToClose(s, d, NO_LIMITS, 'main'), true);
  assert.equal(asksToClose(s, d, NO_LIMITS, 'leave'), false);
  assert.equal(asksToClose(s, EMPTY, NO_LIMITS, 'main'), false);
  assert.equal(asksToClose(null, d, NO_LIMITS, 'main'), false);
  assert.equal(asksToClose({ noDesign: true, settings: [] }, EMPTY, NO_LIMITS, 'main'), false);
});

test('panel: an area says in one line what it must meet, whose instructions it follows and what it uses', (t) => {
  const s = real(t);
  const { used, rest } = areasOf(s);
  assert.equal(used.length + rest.length, 10);
  for (const x of [...used, ...rest]) assert.ok(areaLine(s, EMPTY, x.id), x.id);
  const line = (d) => areaLine(s, d, 'code');
  assert.equal(line(EMPTY), "pp-suite's instructions");
  const d = write(s, choose(s, EMPTY, 'tool:lean-code', 'skill:security-review'), 'instructions:code', 'project', 'Small functions.');
  assert.equal(line(d), 'Your instructions · security-review');
  assert.match(areaLine(s, choose(s, EMPTY, 'security', 'strict'), 'security'), /^Strict/, 'it follows what is not saved yet');
});

test('panel: instructions are one change for each area, and the same text again is none', (t) => {
  const s = real(t);
  const id = 'instructions:tests';
  let d = write(s, EMPTY, id, 'project', 'Ours.');
  d = write(s, d, id, 'personal', 'Mine.');
  assert.equal(countChanges(s, d, NO_LIMITS), 1);
  assert.deepEqual(waiting(s, d, NO_LIMITS), [{ title: 'Tests: instructions', from: "pp-suite's", to: "This project's" }]);
  assert.deepEqual(changesOf(s, d), { instructions: { tests: { personal: 'Mine.', project: 'Ours.' } } });
  assert.equal(writtenOf(s, d, id, 'personal'), 'Mine.');
  d = write(s, write(s, d, id, 'project', ' '), id, 'personal', '');
  assert.equal(changesOf(s, d), null);
  const saved = { ...s, settings: s.settings.map((x) => (x.id === id ? { ...x, value: 'project', label: "This project's", texts: { project: 'Ours.', personal: '' } } : x)) };
  assert.equal(shown(saved, write(saved, EMPTY, id, 'project', 'Ours, longer.'), id).label, "This project's, changed");
  assert.equal(shown(saved, write(saved, EMPTY, id, 'project', ''), id).label, "pp-suite's");
  assert.equal(changesOf(saved, write(saved, EMPTY, id, 'project', 'Ours.\n')), null);
});
