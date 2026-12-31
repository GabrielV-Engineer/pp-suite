import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FAKE, done } from './automatic.mjs';
import { errors, git, ppc } from './joinproject.mjs';
import { BOTH, ONE, strict } from './strictproject.mjs';

// docs/parallel-plan.md, PAR-37: what a trial with real chats found. Two strict slices with the same test file closed before either was joined:
// the merge was settled by a chat after the close, and nobody asked the person about the approved tests it changed.

const SHARED = 'tests/shared.test.ts';
const files = { [SHARED]: `${Array.from({ length: 12 }, (_, i) => `case ${i}`).join('\n')}\n` };

/** Both approved, built and closed in their folders, and neither joined. */
function bothClosed(t, word) {
  const p = strict(t, { 'SL-003': [word], 'SL-006': [word] }, { files });
  p.run();
  p.yes(...BOTH);
  p.run();
  while (p.questions().length < 2) p.run();
  p.yes(...BOTH);
  for (const id of BOTH) spawnSync(join(FAKE, 'claude'), ['--session-id', id], { cwd: p.folder(id), env: p.env });
  assert.deepEqual(BOTH.map((id) => [p.slice(id).status, done(p, id)]), [['done', false], ['done', false]]);
  return p;
}
const ask = (p, id = 'SL-006') => ppc(p.dir, 'ask', id, '--change-tests', 'keep what each slice tests', `../app-${id}`);

test('two strict slices that closed at once with the same test file: the person is asked before the second is joined', (t) => {
  for (const word of ['strict-conflict', 'strict-shared']) {
    const p = bothClosed(t, word);
    const r = p.run();
    assert.equal(r.status, 'decide', JSON.stringify(r));
    assert.deepEqual([done(p, 'SL-003'), done(p, 'SL-006')], [true, false]);
    const [q] = p.questions();
    assert.match(q.question, /Reopen the approved tests of SL-006[\s\S]*tests\/shared\.test\.ts/);
    assert.equal(p.run().status, 'waiting', 'it is not asked twice');
    assert.equal(p.slice('SL-006').status, 'done', 'nothing changes until the person says so');
    p.yes('SL-006');
    assert.deepEqual([p.slice('SL-006').status, p.slice('SL-006').phase, p.slice('SL-006').audit], ['in_progress', 'red', undefined]);
    assert.equal(p.slice('SL-006').tests_changes[0].phase, 'closed');
    assert.equal(ppc(p.folder('SL-006'), 'check-git', '.').status, 0, 'the commit that closed it is no false close now');
    git(p.folder('SL-006'), 'commit', '-q', '--allow-empty', '-m', 'chore(SL-006): close slice');
    assert.match(ppc(p.folder('SL-006'), 'check-git', '.').stdout, /C16/, 'another one while it is open is');
    git(p.folder('SL-006'), 'reset', '-q', '--soft', 'HEAD~1');
    assert.equal(p.run().status, 'decide');
    assert.match(p.questions()[0].question, /Do the red tests of SL-006/);
    assert.deepEqual(p.drive().joined.sort(), BOTH);
    const text = readFileSync(join(p.dir, SHARED), 'utf8');
    assert.ok(BOTH.every((id) => text.includes(id)));
    assert.deepEqual(errors(p.dir), []);
  }
});

test('a merge settled by hand after the close is not joined until the person approves its tests', (t) => {
  const p = bothClosed(t, 'strict-conflict');
  p.run();
  const f = p.folder('SL-006');
  spawnSync('git', ['merge', '-q', 'main'], { cwd: f });
  writeFileSync(join(f, SHARED), 'weaker\n');
  git(f, 'add', '-A');
  git(f, 'commit', '-qm', 'merge main');
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-006');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /tests\/shared\.test\.ts[\s\S]*ppc ask SL-006 --change-tests ".*" \.\.\/app-SL-006/);
  assert.equal(done(p, 'SL-006'), false);
  // the command it names works as it is printed
  const command = /ppc (ask SL-006 .*)$/m.exec(r.stderr)[1];
  assert.match(spawnSync('sh', ['-c', `node ${new URL('../bin/ppc.mjs', import.meta.url).pathname} ${command}`], { cwd: p.dir, encoding: 'utf8' }).stdout, /ppc change-tests SL-006/);
});

test('a conflict that is not only in tests is settled by hand, as before', (t) => {
  const p = bothClosed(t, 'strict-conflict');
  for (const id of BOTH) {
    writeFileSync(join(p.folder(id), 'shared.txt'), id);
    git(p.folder(id), 'add', 'shared.txt');
    git(p.folder(id), 'commit', '-qm', 'docs: shared');
  }
  const r = p.run();
  assert.match(r.held.find((h) => h.slice === 'SL-006').why, /shared\.txt[\s\S]*Bring main into its branch/);
  assert.equal(p.questions().length, 0);
});

test('a test that changed after the close with no merge at all is not joined either', (t) => {
  const p = strict(t, { 'SL-003': ['strict'] }, { only: ['SL-003'], settings: ONE });
  p.run();
  p.yes('SL-003');
  p.run();
  p.yes('SL-003');
  spawnSync(join(FAKE, 'claude'), ['--session-id', 'x'], { cwd: p.folder('SL-003'), env: p.env });
  const f = p.folder('SL-003');
  writeFileSync(join(f, 'tests/SL-003.test.ts'), 'weaker\n');
  git(f, 'commit', '-qam', 'chore: tidy');
  assert.equal(p.run().status, 'decide');
  assert.equal(done(p, 'SL-003'), false);
});

test('only a closed strict slice that is not in the main branch can be reopened', (t) => {
  const p = bothClosed(t, 'strict-conflict');
  assert.equal(ask(p).status, 0);
  git(p.folder('SL-006'), 'switch', '-q', '-c', 'other');
  assert.match(ask(p).stderr, /not on its branch/);
  git(p.folder('SL-006'), 'switch', '-q', 'slice/SL-006');
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003', '--keep-folder').status, 0);
  for (const r of [ask(p, 'SL-003'), ppc(p.dir, 'change-tests', 'SL-003', '--reason', 'keep what each slice tests', '--by', 'Owner', '../app-SL-003')]) {
    assert.equal(r.status, 1);
    assert.match(r.stderr, /already in main/);
  }
  assert.equal(p.slice('SL-003').status, 'done');
});
