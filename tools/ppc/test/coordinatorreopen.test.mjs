import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { done } from './automatic.mjs';
import { errors } from './joinproject.mjs';
import { BOTH, ONE, strict } from './strictproject.mjs';

// docs/parallel-plan.md, PAR-36: strict slices in the automatic pace, with a stand-in for `claude`. No real chat is launched here.

test('tests that are sent back are changed by another chat, with the words of the person, as often as they ask', (t) => {
  const p = strict(t, { 'SL-003': ['strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  p.run();
  for (const words of ['the answer is 204 and not 200', 'use a title of 80 characters', 'one more case for the empty title', 'the last case is not needed']) {
    p.back('SL-003', words);
    assert.equal(p.questions().length, 0, 'nothing to answer until they are changed');
    assert.equal(p.run().status, 'decide');
    assert.match(readFileSync(join(p.folder('SL-003'), 'tests/SL-003.test.ts'), 'utf8'), new RegExp(words));
    assert.match(p.questions()[0].question, new RegExp(words));
  }
  const r = p.drive();
  assert.deepEqual(r.joined, ['SL-003'], JSON.stringify(r.held));
  assert.equal(p.launches('SL-003').length, 6, 'more than the four of one stretch: the person decided between them');
  assert.deepEqual(errors(p.dir), []);
});

test('a test found wrong while the code is written: the person reopens it from the main folder, and the slice closes with the new one', (t) => {
  const p = strict(t, { 'SL-003': ['strict', 'strict-wrong', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  p.run();
  p.yes('SL-003');
  assert.equal(p.run().status, 'decide');
  const [q] = p.questions();
  assert.match(q.question, /Reopen the approved tests[\s\S]*204/);
  assert.match(q.options[0].label, /ppc change-tests SL-003 --reason "the answer is 204 and not 200" \.\.\/app-SL-003$/);
  assert.equal(p.slice('SL-003').phase, 'green');
  p.yes('SL-003');
  assert.equal(p.slice('SL-003').phase, 'red');
  assert.deepEqual(p.drive().joined, ['SL-003']);
  assert.match(readFileSync(join(p.dir, 'tests/SL-003.test.ts'), 'utf8'), /204/);
  assert.deepEqual(errors(p.dir), []);
});

test('two strict slices with the same test file: the second is approved again with both in, with or without a conflict', (t) => {
  const SHARED = 'tests/shared.test.ts';
  for (const word of ['strict-shared', 'strict-conflict']) {
    const p = strict(t, { 'SL-003': [word], 'SL-006': [word] }, { files: { [SHARED]: `${Array.from({ length: 12 }, (_, i) => `case ${i}`).join('\n')}\n` } });
    p.run();
    p.yes(...BOTH);
    p.run();
    while (p.questions().length < 2) p.run();
    p.yes('SL-003'); // the other one is approved once this one is in the main branch
    while (!done(p, 'SL-003')) p.run();
    const r = p.drive();
    assert.deepEqual(r.joined.sort(), BOTH, JSON.stringify(r.held));
    assert.deepEqual(errors(p.dir), []);
    const text = readFileSync(join(p.dir, SHARED), 'utf8');
    assert.ok(BOTH.every((id) => text.includes(id)));
    assert.deepEqual(BOTH.map((id) => p.slice(id).tests_changes?.length ?? 0), [0, 1], 'only the second was asked again');
  }
});
