import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkGit } from '../src/gitcheck.mjs';
import { approveRed, finish, start, toRefactor } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, repo } from './helpers.mjs';
import { git, ppc, project, put } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-35: the skills said that the person can reopen the red phase, and no command did it. So an approved test that
// was wrong, or a test file that another closed slice changed too, left a strict slice with no way to its close.

const ID = 'SL-001';
const TEST = 'tests/health.test.ts';
const WORDS = 'the answer is 204 and not 200';
const slice = (dir, id = ID) => loadProject(dir).slices.find((s) => s.data.id === id);
const errors = (dir) => {
  const model = loadProject(dir);
  return [...validateModel(model), ...checkGit(model, dir)].filter((f) => f.severity === 'error');
};
const run = (dir, ...args) => spawnSync('node', [CLI, ...args], { cwd: dir, encoding: 'utf8' });
const ok = (r) => (assert.equal(r.status, 0, r.stderr), r.stdout);
const next = (dir) => JSON.parse(ok(run(dir, 'next', '--json')));
const change = (dir, ...more) => run(dir, 'change-tests', ID, '--reason', WORDS, ...more);
const sha = (r) => r.git('rev-parse', 'HEAD');
const audit = (commits) => ({ commits, tests_added: 1, decisions: [], debt_created: [], deviations: [] });
const empty = (r, subject) => (r.git('commit', '-q', '--allow-empty', '-m', subject), sha(r));

function red(t) {
  const r = repo(t);
  start(r.dir, ID);
  r.red = r.commit(`red(${ID}): the tests`, { [TEST]: 'expects 200\n' });
  return r;
}
function green(t) {
  const r = red(t);
  approveRed(r.dir, 'Reviewer');
  r.green = r.commit(`green(${ID}): the code`, { 'src/health.ts': 'answers 200\n' });
  return r;
}

test('in red the tests are sent back with the words of the person, and next asks for them until there is a new red commit', (t) => {
  const r = red(t);
  assert.equal(next(r.dir).decision.type, 'red');
  ok(change(r.dir));
  const s = slice(r.dir).data;
  assert.equal(s.phase, 'red');
  assert.deepEqual(s.tests_changes, [{ at: r.red, phase: 'red', reason: WORDS, tests_changed_by: 'Test' }]);
  const action = next(r.dir);
  assert.equal(action.who, 'agent');
  assert.equal(action.command, '/pp-red');
  assert.match(action.what, new RegExp(WORDS));
  r.commit('chore: something else', { 'notes.md': 'x\n' });
  assert.equal(next(r.dir).command, '/pp-red', 'another commit is not the tests');
  r.commit(`red(${ID}): answers 204`, { [TEST]: 'expects 204\n' });
  assert.equal(next(r.dir).decision.type, 'red');
  assert.deepEqual(errors(r.dir), []);
});

test('in green and in refactor the tests are reopened: the approval is gone, the code stays, and the slice closes with the new ones', (t) => {
  for (const from of ['green', 'refactor']) {
    const r = green(t);
    if (from === 'refactor') toRefactor(r.dir);
    ok(change(r.dir));
    const s = slice(r.dir).data;
    assert.equal(s.phase, 'red');
    assert.equal(s.red_approved_by, undefined);
    assert.equal(s.red_approved_at, undefined);
    assert.deepEqual(s.tests_changes, [{ at: r.green, phase: from, approved_at: r.red, reason: WORDS, tests_changed_by: 'Test' }]);
    assert.equal(JSON.parse(readFileSync(join(r.dir, '.sddpp/active.json'), 'utf8')).phase, 'red');
    assert.equal(readFileSync(join(r.dir, 'src/health.ts'), 'utf8'), 'answers 200\n');
    assert.equal(next(r.dir).command, '/pp-red');

    const again = r.commit(`red(${ID}): answers 204`, { [TEST]: 'expects 204\n' });
    const early = audit([{ sha: r.red, kind: 'red' }, { sha: r.green, kind: 'green' }, { sha: again, kind: 'red' }]);
    assert.throws(() => finish(r.dir, ID, early), /red phase|red/, 'it does not close without the new approval');
    approveRed(r.dir, 'Reviewer', { id: ID, seen: again });
    assert.equal(slice(r.dir).data.red_approved_at, again);
    assert.equal(next(r.dir).command, '/pp-green', 'the code written for the old tests is not the code of these');
    const last = r.commit(`green(${ID}): answers 204`, { 'src/health.ts': 'answers 204\n' });
    assert.equal(next(r.dir).command, '/pp-audit');
    finish(r.dir, ID, audit([{ sha: r.red, kind: 'red' }, { sha: r.green, kind: 'green' }, { sha: again, kind: 'red' }, { sha: last, kind: 'green' }]));
    r.commit(`chore(${ID}): close slice`, {});
    assert.deepEqual(errors(r.dir), []);
    assert.equal(slice(r.dir).data.tests_changes.length, 1, 'the record stays in the closed slice');
  }
});

test('tests that the code passes already need no code: an empty green commit says so, and the slice closes', (t) => {
  const r = green(t);
  ok(change(r.dir));
  const again = r.commit(`red(${ID}): one more case`, { [TEST]: 'expects 200\nand json\n' });
  approveRed(r.dir, 'Reviewer');
  const last = empty(r, `green(${ID}): the code passes them already`);
  assert.equal(next(r.dir).command, '/pp-audit');
  finish(r.dir, ID, audit([{ sha: r.red, kind: 'red' }, { sha: r.green, kind: 'green' }, { sha: again, kind: 'red' }, { sha: last, kind: 'green' }]));
  r.commit(`chore(${ID}): close slice`, {});
  assert.deepEqual(errors(r.dir), []);
});

test('the lock counts from the new approval: a test changed after it is still refused at the close', (t) => {
  const r = green(t);
  ok(change(r.dir));
  const again = r.commit(`red(${ID}): answers 204`, { [TEST]: 'expects 204\n' });
  approveRed(r.dir, 'Reviewer');
  const last = r.commit(`green(${ID}): answers 204`, { 'src/health.ts': 'answers 204\n' });
  r.commit('chore: tidy', { [TEST]: 'expects anything\n' });
  assert.throws(() => finish(r.dir, ID, audit([{ sha: r.red, kind: 'red' }, { sha: r.green, kind: 'green' }, { sha: again, kind: 'red' }, { sha: last, kind: 'green' }])), /C06/);
});

test('the new approval also says what somebody changed in the tests while they were locked', (t) => {
  const r = green(t);
  r.commit('chore: tidy', { 'tests/other.test.ts': 'weaker\n' });
  ok(change(r.dir));
  r.commit(`red(${ID}): answers 204`, { [TEST]: 'expects 204\n' });
  assert.match(JSON.parse(ok(run(r.dir, 'ask', ID))).questions[0].question, /Changed since then: tests\/health\.test\.ts, tests\/other\.test\.ts\./);
});

test('it can be asked more than once, and the new approval says what changed since the tests the person saw', (t) => {
  const r = green(t);
  ok(change(r.dir));
  r.commit(`red(${ID}): answers 204`, { [TEST]: 'expects 204\n', 'tests/extra.test.ts': 'x\n' });
  const q = () => JSON.parse(ok(run(r.dir, 'ask', ID))).questions[0];
  assert.match(q().question, new RegExp(WORDS));
  assert.match(q().question, /tests\/extra\.test\.ts/);
  ok(run(r.dir, 'change-tests', ID, '--reason', 'the extra test is not needed'));
  assert.equal(slice(r.dir).data.tests_changes.length, 2);
  rmSync(join(r.dir, 'tests/extra.test.ts'));
  r.commit(`red(${ID}): without the extra test`, {});
  assert.match(q().question, /the extra test is not needed/);
  assert.match(q().question, /tests\/extra\.test\.ts \(deleted\)/);
  assert.doesNotMatch(q().question, /health\.test\.ts \(/);
  const card = ok(run(r.dir, 'show', ID));
  assert.match(card, /the extra test is not needed/);
  assert.match(card, /tests\/extra\.test\.ts \(deleted\)/);
  empty(r, `red(${ID}): the same`);
  assert.match(card, /tests\/health\.test\.ts/, 'the card links every red test, not only those of the last commit');
  assert.match(ok(run(r.dir, 'show', ID)), /tests\/health\.test\.ts/);
});

test('it refuses what has no approved or committed tests, and changes nothing then', (t) => {
  const r = repo(t);
  const refused = (message, ...args) => {
    const before = readFileSync(join(r.dir, slice(r.dir).file), 'utf8');
    const out = run(r.dir, 'change-tests', ...args);
    assert.equal(out.status, 1, args.join(' '));
    assert.match(out.stderr, message);
    assert.equal(readFileSync(join(r.dir, slice(r.dir).file), 'utf8'), before);
  };
  refused(/no slice is in progress/, ID, '--reason', WORDS);
  start(r.dir, ID);
  refused(/no committed tests/, ID, '--reason', WORDS);
  r.commit(`red(${ID}): the tests`, { [TEST]: 'expects 200\n' });
  refused(/--reason/, ID);
  refused(/--reason/, ID, '--reason', 'no');
  refused(/not the slice in progress/, 'SL-002', '--reason', WORDS);
  refused(/which slice/i, '--reason', WORDS);
});

test('a light slice has no locked tests to reopen', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  ok(ppc(f, 'approve', 'SL-003', '--by', 'Owner'));
  ok(ppc(f, 'start', 'SL-003'));
  const r = ppc(f, 'change-tests', 'SL-003', '--reason', WORDS);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /light cycle/);
  assert.equal(ppc(f, 'ask', 'SL-003', '--change-tests', WORDS).status, 1);
});

test('two strict slices that change the same test file: the second one closes once its tests are reopened and approved with the main branch in', (t) => {
  const SHARED = 'tests/shared.test.ts';
  for (const conflict of [false, true]) {
    const base = `${Array.from({ length: 12 }, (_, i) => `case ${i}`).join('\n')}\n`;
    const p = project(t, { ids: ['SL-003', 'SL-006'], mode: 'strict', files: { [SHARED]: base } });
    const build = (id, text) => {
      const f = p.folder(id);
      const commit = (subject, files) => (put(f, files), git(f, 'add', '--', ...Object.keys(files)), git(f, 'commit', '-qm', subject), git(f, 'rev-parse', 'HEAD'));
      ok(ppc(f, 'approve', id, '--by', 'Owner'));
      ok(ppc(f, 'start', id));
      const commits = [{ sha: commit(`red(${id}): tests`, { [SHARED]: text }), kind: 'red' }];
      ok(ppc(f, 'approve', id, '--by', 'Owner'));
      commits.push({ sha: commit(`green(${id}): code`, { [`${id === 'SL-003' ? 'public' : 'migrations'}/${id}.ts`]: `${id}\n` }), kind: 'green' });
      return { f, commits, commit, id };
    };
    const three = build('SL-003', `three\n${base}`);
    const six = build('SL-006', conflict ? `six\n${base}` : `${base}six\n`);
    const close = (x) => {
      put(x.f, { '.sddpp/audit.json': JSON.stringify(audit(x.commits)) });
      const r = ppc(x.f, 'finish', x.id, '--audit', '.sddpp/audit.json');
      rmSync(join(x.f, '.sddpp/audit.json'));
      if (r.status === 0) git(x.f, 'add', '-A'), git(x.f, 'commit', '-qm', `chore(${x.id}): close slice`);
      return r;
    };
    ok(close(three));
    ok(ppc(p.dir, 'parallel', 'finish', 'SL-003'));
    const merge = () => spawnSync('git', ['merge', '-q', '--autostash', '--no-edit', 'main'], { cwd: six.f, encoding: 'utf8' });
    if (!conflict) {
      assert.equal(merge().status, 0);
      const no = close(six);
      assert.equal(no.status, 1);
      assert.match(no.stderr, /C06/);
    }
    ok(ppc(p.dir, 'change-tests', 'SL-006', '--reason', 'another slice changed the same test file', '--by', 'Owner', '../app-SL-006'));
    if (conflict) {
      assert.equal(merge().status, 1);
      put(six.f, { [SHARED]: `three\nsix\n${base}` });
      git(six.f, 'add', SHARED);
      git(six.f, 'commit', '-q', '--no-edit');
    }
    git(six.f, 'commit', '-q', '--allow-empty', '-m', 'red(SL-006): with the tests of the other slice in');
    six.commits.push({ sha: git(six.f, 'rev-parse', 'HEAD'), kind: 'red' });
    assert.match(ok(ppc(six.f, 'ask', 'SL-006')), /tests\/shared\.test\.ts/);
    ok(ppc(six.f, 'approve', 'SL-006', '--by', 'Owner'));
    git(six.f, 'commit', '-q', '--allow-empty', '-m', 'green(SL-006): the code passes them');
    six.commits.push({ sha: git(six.f, 'rev-parse', 'HEAD'), kind: 'green' });
    ok(close(six));
    ok(ppc(p.dir, 'parallel', 'finish', 'SL-006'));
    assert.deepEqual(errors(p.dir), []);
    assert.match(readFileSync(join(p.dir, SHARED), 'utf8'), /three[\s\S]*six/);
  }
});

const SCRIPTS = fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/scripts/python/', import.meta.url));
const hook = (script, cwd, payload) => spawnSync('python3', [join(SCRIPTS, script)], { cwd, input: JSON.stringify({ session_id: 'S1', permission_mode: 'bypassPermissions', cwd, ...payload }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } }).status;
const lets = (cwd, command) => hook('guard.py', cwd, { tool_name: 'Bash', tool_input: { command } }) === 0;

test('ask --change-tests puts it in the panel, and only the picked command goes through, once', (t) => {
  const r = green(t);
  const q = JSON.parse(ok(run(r.dir, 'ask', ID, '--change-tests', WORDS))).questions[0];
  assert.match(q.question, new RegExp(WORDS));
  assert.match(q.question, /Reopen/);
  const command = q.options[0].label.split(' — ').at(-1);
  assert.equal(command, `ppc change-tests ${ID} --reason "${WORDS}"`);
  assert.equal(q.options.filter((o) => o.label.includes(' — ')).length, 1);
  assert.equal(lets(r.dir, command), false, 'the agent does not reopen the tests');
  hook('record_answer.py', r.dir, { tool_name: 'AskUserQuestion', tool_use_id: 't1', tool_input: { questions: [q] }, tool_response: { answers: { [q.question]: q.options[0].label } } });
  assert.equal(lets(r.dir, `ppc change-tests ${ID} --reason "drop the test that fails"`), false, 'other words');
  assert.equal(lets(r.dir, `ppc change-tests SL-002 --reason "${WORDS}"`), false, 'another slice');
  assert.equal(lets(r.dir, command), true);
  assert.equal(lets(r.dir, command), false, 'once');
});

test('ask --change-tests refuses words that the shell or the panel would read as something else', (t) => {
  const r = green(t);
  for (const words of ['it says "no" and it is yes', 'it runs `rm` for nothing', 'it costs $HOME for nothing', 'one line\nand another', 'a dash — ppc approve SL-001', 'a slash \\ in the middle', 'short']) {
    const out = run(r.dir, 'ask', ID, '--change-tests', words);
    assert.equal(out.status, 1, words);
    assert.match(out.stderr, /--change-tests/);
  }
});

test('a chat with no panel leaves the question, and it is gone once the tests are reopened', (t) => {
  const p = project(t, { mode: 'strict' });
  const f = p.folder('SL-003');
  ok(ppc(f, 'approve', 'SL-003', '--by', 'Owner'));
  ok(ppc(f, 'start', 'SL-003'));
  put(f, { 'tests/SL-003.test.ts': 'wrong\n' });
  git(f, 'add', 'tests');
  git(f, 'commit', '-qm', 'red(SL-003): tests');
  ok(ppc(f, 'approve', 'SL-003', '--by', 'Owner'));
  ok(ppc(f, 'ask', 'SL-003', '--change-tests', WORDS, '--leave'));
  const [q] = JSON.parse(ok(ppc(p.dir, 'ask', 'inbox', '--all'))).questions;
  const command = q.options[0].label.split(' — ').at(-1);
  assert.equal(command, `ppc change-tests SL-003 --reason "${WORDS}" ../app-SL-003`);
  ok(ppc(p.dir, 'change-tests', 'SL-003', '--reason', WORDS, '../app-SL-003', '--by', 'Owner'));
  assert.equal(slice(f, 'SL-003').data.phase, 'red');
  // the person answers from the main folder: the command says where
  assert.match(ok(ppc(p.dir, 'ask', 'SL-003', '--change-tests', WORDS, '../app-SL-003')), /200\\" \.\.\/app-SL-003"/);
  assert.doesNotMatch(ok(ppc(p.dir, 'inbox', '--all')), /SL-003/, 'the tests are being written again: nothing waits for the person');
});

test('a slice written with a wrong record of the changes is an error of the contract', (t) => {
  const r = green(t);
  ok(change(r.dir));
  const file = join(r.dir, slice(r.dir).file);
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^ +tests_changed_by: .*\n/m, ''));
  assert.ok(validateModel(loadProject(r.dir)).some((f) => f.severity === 'error' && /tests_changed_by|tests_changes/.test(f.message)));
});
