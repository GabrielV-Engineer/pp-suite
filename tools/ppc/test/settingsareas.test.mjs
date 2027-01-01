import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AREAS } from '../src/practices.mjs';
import { ROLES } from '../src/tools.mjs';
import { STANDARDS } from '../src/standards.mjs';
import { project } from './settingsproject.mjs';

// The settings by subject (docs/settings-plan.md, "By subject"): what each must meet, how Claude does it and what it uses are in one place.

const OURS = '.sddpp/practices/tests.md';
const MINE = '.config/pp-suite/practices/tests.md';
const text = (p, file) => readFileSync(join(p.dir, file), 'utf8');

test('areas: every standard, every practice and every role has a place, and no setting is without one', (t) => {
  const s = project(t).read();
  const places = new Set(s.sections.map((x) => x.id));
  for (const row of s.settings) assert.ok(places.has(row.section), `${row.id}: ${row.section}`);
  const ids = new Set(s.settings.map((x) => x.id));
  for (const x of STANDARDS) assert.ok(ids.has(x.id), x.id);
  for (const a of AREAS) assert.ok(ids.has(`instructions:${a.id}`), a.id);
  // a role that does not apply to the design is not offered, so only its place is checked
  for (const row of s.settings.filter((x) => x.kind === 'tool')) assert.ok(ROLES.some((r) => `tool:${r.id}` === row.id));
  assert.equal(new Set(s.settings.map((x) => x.id)).size, s.settings.length, 'nothing is in two places');
  assert.ok(!s.settings.some((x) => x.chat === '/pp-practices'), 'the instructions are written here, not in the chat');
});

test('areas: one that the design does not need says so, and a choice in it brings it back', (t) => {
  const p = project(t);
  const file = join(p.dir, '.architect/blueprint.yaml');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/kind: (backend|database|infra)/g, 'kind: library'));
  const used = () => Object.fromEntries(p.read().sections.filter((x) => x.area).map((x) => [x.id, x.used]));
  assert.deepEqual([used().data, used().security, used().code, used().interface], [false, false, true, true]);
  p.ok('decide-standard', 'security', '--adopt', 'basic', '--by', 'Owner');
  assert.equal(used().security, true);
});

test('instructions: written for the project or for the person, where /pp-practices writes them', (t) => {
  const p = project(t);
  assert.deepEqual([p.row('instructions:tests').value, p.row('instructions:tests').label, p.row('instructions:security').label], ['default', "pp-suite's", 'None yet']);
  const mine = p.save({ instructions: { tests: { personal: 'Property tests.' } } });
  assert.equal(text(p, MINE), 'Property tests.\n');
  assert.ok(!mine.left.some((x) => /practices/.test(x)), 'nothing of it goes in git');
  assert.equal(p.row('instructions:tests').value, 'personal');
  const saved = p.save({ instructions: { tests: { project: 'Given/When/Then.\nNever mock the database.\n\n' } } });
  assert.equal(text(p, OURS), 'Given/When/Then.\nNever mock the database.\n');
  assert.equal(saved.changes.length, 1);
  assert.match(saved.changes[0].text, /\.sddpp\/practices\/tests\.md/);
  assert.ok(saved.left.some((x) => x.includes(OURS) && /commit/i.test(x)));
  assert.deepEqual(p.row('instructions:tests').texts, { project: 'Given/When/Then.\nNever mock the database.', personal: 'Property tests.' });
  assert.match(p.ok('practices', 'tests'), /Given\/When\/Then/);
});

test('instructions: an empty text takes them out, and what was under them is followed again', (t) => {
  const p = project(t);
  p.save({ instructions: { tests: { project: 'Ours here.', personal: 'Mine here.' } } });
  const plan = p.preview({ instructions: { tests: { project: '  ' } } });
  assert.match(plan.changes[0].text, /deleted/i, 'the review says that a file goes');
  assert.ok(existsSync(join(p.dir, OURS)), 'a preview writes nothing');
  p.save({ instructions: { tests: { project: '  ' } } });
  assert.equal(existsSync(join(p.dir, OURS)), false);
  assert.equal(p.row('instructions:tests').value, 'personal');
});

test('instructions: refused whole when something is wrong, with the files as they were', (t) => {
  const p = project(t);
  p.save({ instructions: { tests: { personal: 'Mine here.' } } });
  const before = p.state();
  for (const bad of [
    { instructions: { nothing: { project: 'x' } } }, { instructions: { tests: { everybody: 'x' } } }, { instructions: { tests: { project: 3 } } },
    { instructions: { tests: { project: 'x'.repeat(20001) } } }, { instructions: [] },
    { instructions: { tests: { personal: 'Other.' } }, set: { security: 'paranoid' } }, { instructions: { tests: { personal: 'Mine here.' } } },
  ]) {
    const r = p.apply(bad);
    assert.equal(r.status, 1, JSON.stringify(bad).slice(0, 80));
    assert.equal(p.state(), before);
  }
  const seen = p.read().seen;
  writeFileSync(join(p.dir, MINE), 'Changed elsewhere.\n');
  assert.equal(p.apply({ instructions: { tests: { personal: 'Other.' } } }, seen).status, 3, 'what another chat wrote is not lost');
  assert.equal(text(p, MINE), 'Changed elsewhere.\n');
});

test('the map: whether it is drawn, opens by itself and who shares what it says, with the rest of the work', (t) => {
  const p = project(t);
  const settings = () => JSON.parse(text(p, '.sddpp/map/settings.json'));
  assert.deepEqual(['map', 'map-open', 'map-descriptions'].map((id) => p.row(id).section), ['work', 'work', 'work']);
  p.save({ set: { map: 'on' } });
  assert.deepEqual(settings(), { html: true, open: false, descriptions: 'clone' }, 'without a remote, the recommended place');
  p.save({ set: { 'map-open': 'on', 'map-descriptions': 'shared' } });
  assert.deepEqual(settings(), { html: true, open: true, descriptions: 'shared' });
});

test('work: what a new folder runs, and how many chats a run may open', (t) => {
  const p = project(t);
  p.save({ set: { parallel: 'on', opens: 'pp-suite', prepare: 'sh scripts/folder.sh', sessions: '6' } });
  const pace = JSON.parse(p.ok('pace', '--json'));
  assert.deepEqual([pace.prepare, pace.sessions], ['sh scripts/folder.sh', 6]);
  for (const sessions of ['0', '51', '1.5', 'x']) assert.equal(p.apply({ set: { sessions } }).status, 1, sessions);
});
