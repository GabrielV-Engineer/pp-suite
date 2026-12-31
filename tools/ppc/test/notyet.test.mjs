import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../src/load.mjs';
import { nextJson, nextSteps, renderNext } from '../src/next.mjs';
import { putOff } from '../src/session.mjs';
import { CLI, repo } from './helpers.mjs';

// The rehearsal of the incident cycle (docs/incident-cycle-trial.md): 8 of 34 questions were the same "Not yet", asked again at every /pp.
const NOW = 1_800_000_000;
const HOUR = 3600;
const DEBT = 'DEBT-BE-001';
const no = (hoursAgo, declined = [`ppc approve ${DEBT}`, `ppc approve ${DEBT} --drop --reason dropped in the panel`]) => ({ id: `t${hoursAgo}#0`, at: NOW - hoursAgo * HOUR, question: '¿Qué hacemos?', kind: 'option', label: 'Todavía no', declined });
const ledger = (lines) => `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`;
const entry = (dir, id) => loadProject(dir).debt.flatMap((d) => d.data.entries).find((e) => e.id === id);
const ppc = (dir, ...args) => spawnSync('node', [CLI, ...args], { cwd: dir, encoding: 'utf8' });

test('not yet: a proposed debt answered so is not asked again for a day, and is still named', (t) => {
  const r = repo(t);
  const m = loadProject(r.dir);
  assert.ok(nextSteps(m, []).waiting.some((a) => a.decision?.id === DEBT), 'without the answer it waits');
  r.write({ '.sddpp/answers.jsonl': ledger([no(2)]) });
  const next = nextSteps(m, [], [], { putOff: putOff(r.dir), now: NOW });
  assert.ok(!next.waiting.some((a) => a.decision?.id === DEBT));
  assert.deepEqual(next.put_off.map((x) => [x.id, x.until]), [[DEBT, NOW + 22 * HOUR]]);
  assert.equal(next.put_off[0].cost, entry(r.dir, DEBT).cost_of_delay.level);
  assert.deepEqual(nextJson(next).put_off, next.put_off);
  assert.match(renderNext(next), new RegExp(`Put off by you[\\s\\S]*${DEBT}[\\s\\S]*ppc ask ${DEBT}`));
});

test('not yet: after a day it is asked again', (t) => {
  const r = repo(t);
  r.write({ '.sddpp/answers.jsonl': ledger([no(25)]) });
  const next = nextSteps(loadProject(r.dir), [], [], { putOff: putOff(r.dir), now: NOW });
  assert.ok(next.waiting.some((a) => a.decision?.id === DEBT));
  assert.deepEqual(nextJson(next).put_off, []);
});

test('not yet: the last answer counts, and only one that declined that very debt', (t) => {
  const r = repo(t);
  const off = (lines) => { r.write({ '.sddpp/answers.jsonl': ledger(lines) }); return Object.keys(putOff(r.dir)); };
  assert.deepEqual(off([no(30), no(1)]), [DEBT]);
  assert.equal(putOff(r.dir)[DEBT], NOW - HOUR);
  assert.deepEqual(off([no(1, ['ppc approve SL-001'])]), [], 'a slice goes on being the next step');
  assert.deepEqual(off([no(1, ['ppc approve SL-001 --pays DEBT-BE-001'])]), [], 'no to that slice is not no to the debt');
  assert.deepEqual(off([{ ...no(1), declined: undefined }]), [], 'an answer from an older recorder says nothing');
  assert.deepEqual(off([{ ...no(1), kind: 'own-words' }]), []);
  assert.deepEqual(putOff(join(r.dir, 'nowhere')), {});
});

test('not yet: the hook records what was declined, so the CLI stops asking', (t) => {
  const r = repo(t);
  const q = JSON.parse(ppc(r.dir, 'ask', DEBT).stdout).questions[0];
  const script = fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/scripts/python/record_answer.py', import.meta.url));
  const label = q.options.at(-1).label;
  spawnSync('python3', [script], { cwd: r.dir, input: JSON.stringify({ session_id: 'S', cwd: r.dir, tool_name: 'AskUserQuestion', tool_use_id: 'T', tool_input: { questions: [q] }, tool_response: { answers: { [q.question]: label } } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: r.dir } });
  const next = JSON.parse(ppc(r.dir, 'next', '--json').stdout);
  assert.deepEqual(next.put_off.map((x) => x.id), [DEBT]);
  assert.ok(!next.waiting.some((a) => a.decision?.id === DEBT));
  assert.equal(ppc(r.dir, 'ask', DEBT).status, 0, 'the person can still decide it now');
});
