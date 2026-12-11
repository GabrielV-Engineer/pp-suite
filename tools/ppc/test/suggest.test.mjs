import test from 'node:test';
import assert from 'node:assert/strict';
import { loadProject } from '../src/load.mjs';
import { nextSteps, nextJson, renderNext } from '../src/next.mjs';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionContext } from '../src/session.mjs';
import { CLI, EXAMPLE, repo } from './helpers.mjs';

// Claude Code commands only the person can type (/clear, /compact, ...). ppc suggests one when the project's state says it
// helps, in a field of its own: `/pp` runs `actions`, and a command there that starts with "/" would be run as a skill.

const base = () => loadProject(EXAMPLE);
const slice = (m, id) => m.slices.find((s) => s.data.id === id).data;
const closed = (m, id) => Object.assign(slice(m, id), { status: 'done', approved_by: 'reviewer' });
const CLOSE = 'chore(SL-001): close slice';

test('suggest: right after a slice is closed, /clear, because its record is in files and a fresh conversation carries less', () => {
  const m = base();
  closed(m, 'SL-001');
  const r = nextSteps(m, [CLOSE, 'build(SL-001): the skeleton']);
  assert.deepEqual(r.suggest.map((s) => s.command), ['/clear']);
  assert.match(r.suggest[0].why, /SL-001/);
  assert.match(r.suggest[0].why, /ppc next/);
});

test('suggest: nothing when the newest commit is not a close, or the closed slice is not done', () => {
  const m = base();
  closed(m, 'SL-001');
  assert.deepEqual(nextSteps(m, ['build(SL-001): the skeleton', CLOSE]).suggest, []);
  assert.deepEqual(nextSteps(base(), [CLOSE]).suggest, []);
  assert.deepEqual(nextSteps(m, []).suggest, []);
});

test('suggest: nothing while another slice is in progress, since its work is still in the conversation', () => {
  const m = base();
  closed(m, 'SL-001');
  Object.assign(slice(m, 'SL-002'), { status: 'in_progress', phase: 'build', approved_by: 'reviewer' });
  assert.deepEqual(nextSteps(m, [CLOSE]).suggest, []);
});

test('suggest: the text says it under its own heading, as something the person types, and leaves the actions alone', () => {
  const m = base();
  closed(m, 'SL-001');
  const r = nextSteps(m, [CLOSE]);
  const text = renderNext(r);
  assert.match(text, /In Claude Code \(you type it\):\n {2}\/clear/);
  assert.ok(r.actions.every((a) => !a.command.startsWith('/clear')));
  const json = nextJson(r);
  assert.deepEqual(json.suggest, [{ command: '/clear', why: r.suggest[0].why }]);
  assert.notEqual(json.skill, 'clear');
});

test('suggest: left out when asked, so the session start does not tell a fresh session to clear itself', () => {
  const m = base();
  closed(m, 'SL-001');
  const r = nextSteps(m, [CLOSE]);
  assert.doesNotMatch(renderNext(r, { suggest: false }), /\/clear/);
});

test('suggest: through the real commands, `ppc next` says /clear after a close commit and the session start does not', (t) => {
  const r = repo(t);
  const file = '.sddpp/slices/SL-001-deployable-skeleton.md';
  r.commit('chore(SL-001): close slice', { [file]: readFileSync(join(r.dir, file), 'utf8').replace(/^status: .*$/m, 'status: done') });
  const out = spawnSync(process.execPath, [CLI, 'next'], { cwd: r.dir, encoding: 'utf8' }).stdout;
  assert.match(out, /In Claude Code \(you type it\):\n {2}\/clear/);
  assert.doesNotMatch(sessionContext(r.dir), /\/clear/);
});
