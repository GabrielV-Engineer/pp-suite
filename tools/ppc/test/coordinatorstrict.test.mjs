import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { done } from './automatic.mjs';
import { errors, git, ppc } from './joinproject.mjs';
import { BOTH, ONE, strict } from './strictproject.mjs';

// docs/parallel-plan.md, PAR-36: strict slices in the automatic pace, with a stand-in for `claude`. No real chat is launched here.

test('two strict slices reach the main branch: the tests wait for the person, and no code is written before their yes', (t) => {
  const p = strict(t, { 'SL-003': ['strict'], 'SL-006': ['strict'] });
  assert.equal(p.run().status, 'decide');
  p.yes(...BOTH);
  let r = p.run();
  while (p.questions().length < 2) r = p.run();
  if (r.status === 'decide') r = p.run(); // one may have ended after it said so
  for (const id of BOTH) {
    assert.equal(p.slice(id).phase, 'red');
    assert.equal(p.launches(id).length, 1);
    assert.doesNotMatch(git(p.folder(id), 'log', '--format=%s'), /green\(/);
  }
  assert.ok(p.questions().every((q) => / --red [0-9a-f]{12} \.\.\/app-SL-/.test(q.options[0].label)), 'the yes names the tests and the folder');
  if (r.status === 'decide') r = p.run();
  assert.equal(r.status, 'waiting', 'what the person already saw does not wake them again');
  assert.equal(p.log().length, 2, 'and nothing is launched while they think');
  p.yes(...BOTH);
  r = p.drive();
  assert.deepEqual(r.joined.sort(), BOTH);
  assert.equal(r.status, 'finished');
  assert.ok(BOTH.every((id) => done(p, id) && p.launches(id).length === 2));
  assert.deepEqual(errors(p.dir), []);
});

test('a strict slice and a light one go side by side, each in its own cycle', (t) => {
  const p = strict(t, { 'SL-003': ['strict'], 'SL-006': ['work'] }, { light: ['SL-006'] });
  assert.deepEqual(p.drive().joined.sort(), BOTH);
  assert.deepEqual([p.launches('SL-003').length, p.launches('SL-006').length], [2, 1]);
  assert.deepEqual(BOTH.map((id) => p.slice(id).mode), ['strict', 'light']);
  assert.deepEqual(errors(p.dir), []);
});

test('a chat that dies while it writes the code is followed by another one, and the tests stay approved', (t) => {
  const p = strict(t, { 'SL-003': ['strict', 'strict-die', 'strict'] }, { only: ['SL-003'], settings: ONE });
  const r = p.drive();
  assert.deepEqual(r.joined, ['SL-003']);
  assert.equal(p.launches('SL-003').length, 3);
  assert.deepEqual(errors(p.dir), []);
});

test('a refactor slice of a strict project, which has no red tests, is launched like any other', (t) => {
  const p = strict(t, { 'SL-008': ['question'] }, { only: ['SL-008'], settings: ONE });
  const [f] = readdirSync(join(p.dir, '.sddpp/slices')).filter((n) => n.startsWith('SL-008'));
  const file = join(p.dir, '.sddpp/slices', f);
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^depends_on: .*\n/m, ''));
  git(p.dir, 'commit', '-qam', 'free');
  assert.equal(p.run().status, 'decide');
  p.yes('SL-008');
  p.run();
  assert.equal(p.launches('SL-008').length, 1);
});

test('the card of tests that are in another folder links them from here', (t) => {
  const p = strict(t, { 'SL-003': ['strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  p.run();
  const card = ppc(p.dir, 'show', 'SL-003', '../app-SL-003').stdout;
  assert.match(card, /^ {2}\[\.\.\/app-SL-003\/tests\/SL-003\.test\.ts\]\(\.\.\/app-SL-003\/tests\/SL-003\.test\.ts\)$/m);
  // a chat of the person's hears what it always heard; only a launched one is told to finish what has no commit
  writeFileSync(join(p.folder('SL-003'), 'loose.txt'), 'x\n');
  assert.equal(JSON.parse(ppc(p.folder('SL-003'), 'next', '--json').stdout).kind, 'decision');
  assert.match(p.launches('SL-003')[0].args.join(' '), /--change-tests/, 'a launched one is told how to ask for its tests to change');
  assert.match(ppc(p.folder('SL-003'), 'show', 'SL-003').stdout, /^ {2}\[tests\/SL-003\.test\.ts\]\(tests\/SL-003\.test\.ts\)$/m);
});
