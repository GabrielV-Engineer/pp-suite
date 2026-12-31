import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { CLI } from './helpers.mjs';
import { automatic, done, until } from './automatic.mjs';
import { errors, git, ppc } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-36: strict slices in the automatic pace, with a stand-in for `claude` that does what `ppc next` names
// (test/fake/claude). No real chat is launched here.

const BOTH = ['SL-003', 'SL-006'];
const ONE = 'chats: 1\ncost: 10\n';
/** Strict, with only these slices left to build: the others wait for something else. */
function strict(t, plan, { only = BOTH, light = [], ...options } = {}) {
  const p = automatic(t, plan, { mode: 'strict', ...options });
  const dir = join(p.dir, '.sddpp/slices');
  for (const f of readdirSync(dir)) {
    const file = join(dir, f);
    const text = readFileSync(file, 'utf8');
    if (light.includes(f.slice(0, 6))) writeFileSync(file, text.replace(/^status: /m, 'mode: light\nstatus: '));
    else if (!only.includes(f.slice(0, 6)) && !/^SL-00[12]/.test(f)) writeFileSync(file, text.replace(/^depends_on: .*$/m, 'depends_on: [SL-002]'));
  }
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'only these');
  p.slice = (id) => loadProject(existsSync(p.folder(id)) ? p.folder(id) : p.dir).slices.find((s) => s.data.id === id).data;
  p.questions = () => {
    const r = ppc(p.dir, 'ask', 'inbox', '--all');
    return r.status === 0 ? JSON.parse(r.stdout).questions.filter((q) => q.options[0].label.includes('../app-')) : [];
  };
  /** Run, and say yes to all that waits about these slices, until nothing does. */
  p.drive = (max = 12) => {
    let r;
    for (let i = 0; i < max; i++) {
      const ids = [...new Set(p.questions().map((q) => q.header))];
      if (ids.length) p.yes(...ids);
      r = p.run();
      assert.equal(r.code, 0, r.err);
      if (r.status !== 'decide' && !p.questions().length) return r;
    }
    return r;
  };
  p.back = (id, words) => assert.equal(ppc(p.dir, 'change-tests', id, '--reason', words, '--by', 'Owner', `../app-${id}`).status, 0);
  return p;
}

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

test('without a decision of the person, four chats are still the most', (t) => {
  const p = strict(t, { 'SL-003': ['strict-loop'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  const r = p.run();
  assert.equal(r.status, 'waiting');
  assert.match(r.held[0].why, /4 chats did not close it/);
  assert.equal(p.launches('SL-003').length, 4);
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

test('a chat that dies with tests half written: another one ends them before the person is asked', (t) => {
  const p = strict(t, { 'SL-003': ['strict-half', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  assert.equal(p.run().status, 'decide');
  assert.equal(p.launches('SL-003').length, 2);
  assert.match(p.questions()[0].question, /SL-003\.more\.test\.ts/);
  assert.doesNotMatch(p.questions()[0].question, /did not finish/);
  assert.equal(readFileSync(join(p.folder('SL-003'), 'tests/SL-003.more.test.ts'), 'utf8'), 'whole\n');
  assert.deepEqual(p.drive().joined, ['SL-003']);
});

test('tests whose chat did not finish say so in the question, and the answer decides', (t) => {
  const p = strict(t, { 'SL-003': ['strict-dear', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  assert.equal(p.run().status, 'decide');
  assert.match(p.questions()[0].question, /did not finish/);
  assert.match(ppc(p.dir, 'inbox', '--all').stdout, /did not finish/);
  p.back('SL-003', 'write the tests that are missing');
  const f = p.folder('SL-003');
  git(f, 'commit', '-q', '--allow-empty', '-m', 'red(SL-003): by hand');
  assert.doesNotMatch(p.questions()[0].question, /did not finish/, 'these are not the ones of that chat');
  git(f, 'reset', '-q', '--soft', 'HEAD~1');
  assert.equal(p.run().status, 'decide', 'the cost of the other chat does not hold it: the person decided after');
  assert.doesNotMatch(p.questions()[0].question, /did not finish/);
  assert.deepEqual(p.drive().joined, ['SL-003']);
});

test('tests whose chat did not finish may be approved as they are, and the code is written', (t) => {
  const p = strict(t, { 'SL-003': ['strict-dear', 'strict'] }, { only: ['SL-003'], settings: ONE });
  assert.deepEqual(p.drive().joined, ['SL-003']);
  assert.equal(p.launches('SL-003').length, 2);
});

test('the tests of a chat that is still writing them are not offered', async (t) => {
  const p = strict(t, { 'SL-003': ['strict-slow', 'strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  const one = spawn('node', [CLI, 'parallel', 'run'], { cwd: p.dir, env: p.env, stdio: 'ignore' });
  const written = () => existsSync(p.folder('SL-003')) && git(p.folder('SL-003'), 'log', '--format=%s').includes('red(SL-003)');
  assert.ok(await until(written));
  assert.deepEqual(p.questions(), []);
  one.kill('SIGKILL'); // whether or not the program that launched it is there
  assert.deepEqual(p.questions(), []);
  assert.ok(await until(() => p.questions().length === 1), 'they are, once it ends');
  assert.match(p.questions()[0].question, /more\.test\.ts/);
  assert.match(p.questions()[0].question, /did not finish/, 'and say how it ended, though nobody has noted it yet');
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
