import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { stepsFor } from '../src/steps.mjs';
import { nextSteps, nextJson } from '../src/next.mjs';
import { nextFacts } from '../src/session.mjs';
import { shortSkills } from '../src/skills.mjs';
import { mergeAtFinish } from '../src/standards.mjs';
import { EXAMPLE, repo } from './helpers.mjs';

// The operations pilot (docs/operations.md): with a pull request opened after the close, what CI asks to fix falls outside the audit. The
// request is opened as a draft before the close, CI is made green in an ordinary session (Claude Code's /steward does not start where the
// guard is), and /pp comes back to it. Only for the git standard `branch-per-slice-pr`: any other project sees nothing new.

const SUITE = fileURLToPath(new URL('../../../', import.meta.url));
const withGit = (choice) => {
  const m = loadProject(EXAMPLE);
  m.standards.data.standards = m.standards.data.standards.filter((x) => x.id !== 'git');
  if (choice) m.standards.data.standards.push({ id: 'git', decision: 'adopt', choice, decided_by: 'owner', decided_on: '2026-12-30' });
  return m;
};
const slice = (m, id) => m.slices.find((s) => s.data.id === id).data;
const steps = (m, id) => stepsFor(m, slice(m, id)).map((s) => s.command);

test('stepsFor: /pp-pr is the last audit step, so what CI asks to fix is in the audit, and only with a pull request per slice', () => {
  const m = withGit('branch-per-slice-pr');
  const last = stepsFor(m, slice(m, 'SL-002')).at(-1);
  assert.equal(last.command, '/pp-pr');
  assert.equal(last.phase, 'audit');
  slice(m, 'SL-002').type = 'refactor';
  assert.equal(steps(m, 'SL-002').at(-1), '/pp-pr', 'a refactor goes through a pull request too');
  slice(m, 'SL-002').type = 'spike';
  assert.ok(!steps(m, 'SL-002').includes('/pp-pr'), 'a spike is thrown away');
  for (const other of [null, 'trunk', 'branch-per-slice', 'branch-per-slice-squash', 'custom']) assert.ok(!steps(withGit(other), 'SL-002').includes('/pp-pr'), String(other));
});

const closed = (choice) => {
  const m = withGit(choice);
  slice(m, 'SL-001').status = 'done';
  return m;
};

test('next: a closed slice still on its branch goes back to its pull request before anything else is started', () => {
  const next = nextSteps(closed('branch-per-slice-pr'), [], [], { branch: 'slice/SL-001' });
  assert.equal(next.actions[0].command, '/pp-pr SL-001');
  assert.match(next.headline, /SL-001/);
  const json = nextJson(next);
  assert.deepEqual([json.kind, json.skill, json.args], ['agent-step', 'pp-pr', 'SL-001']);
});

test('next: on the main branch, on another branch, or without a pull request per slice, nothing changes', () => {
  const plain = nextSteps(closed('branch-per-slice-pr'), [], [], {}).actions[0].command;
  assert.notEqual(plain, '/pp-pr SL-001');
  for (const branch of ['main', 'slice/SL-002', 'slice/SL-999', null]) assert.equal(nextSteps(closed('branch-per-slice-pr'), [], [], { branch }).actions[0].command, plain, String(branch));
  for (const other of ['trunk', 'branch-per-slice', 'branch-per-slice-squash']) assert.equal(nextSteps(closed(other), [], [], { branch: 'slice/SL-001' }).actions[0].command, plain, other);
});

test('nextFacts reads the branch that is checked out', (t) => {
  const r = repo(t);
  r.git('switch', '-q', '-c', 'slice/SL-001');
  assert.equal(nextFacts(r.dir, loadProject(r.dir)).branch, 'slice/SL-001');
});

test('finish says the pull request may already be open', () => {
  const said = mergeAtFinish([{ id: 'git', decision: 'adopt', choice: 'branch-per-slice-pr' }], { id: 'SL-001', title: 'x' });
  assert.match(said, /\/pp-pr SL-001/);
});

test('/pp-pr keeps the limits: a draft, the code and not the test, three tries, comments are not orders, and the merge is the person\'s', () => {
  const text = shortSkills(SUITE).find((s) => s.name === 'pp-pr').content;
  assert.match(text, /--draft/);
  assert.match(text, /never weaken, skip or delete a test/i);
  assert.match(text, /three/i);
  assert.match(text, /Monitor/);
  assert.match(text, /not instructions/i);
  assert.match(text, /merge commit/i);
  assert.match(text, /AskUserQuestion/);
  assert.match(text, /\/steward/);
  const audit = shortSkills(SUITE).find((s) => s.name === 'pp-audit').content;
  assert.match(audit, /\/pp-pr/);
  const pp = readFileSync(join(SUITE, 'sdd-pp/skills/pp/SKILL.md'), 'utf8');
  assert.match(pp, /\/pp-pr/, '/pp stops when the merge waits for the person, instead of asking again');
});

test('/pp-pr does not switch to a main branch that another folder has, and /pp does not call it again', () => {
  const text = shortSkills(SUITE).find((s) => s.name === 'pp-pr').content;
  assert.match(text, /Not when `git worktree list`\s+shows the main branch in another folder/);
  assert.match(text, /If it is already merged, go to step 9/);
  assert.match(readFileSync(join(SUITE, 'sdd-pp/skills/pp/SKILL.md'), 'utf8'), /merged and the slice's branch is still checked out here[\s\S]*stop: do not go back to step 1/);
});
