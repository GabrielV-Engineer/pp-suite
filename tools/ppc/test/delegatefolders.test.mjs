import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { textOf } from '../src/autonomy.mjs';
import { loadProject } from '../src/load.mjs';
import { close, code, errors, git, ppc } from './joinproject.mjs';
import { ALL, FILE, free } from './delegateproject.mjs';
import { CLI } from './helpers.mjs';

// docs/autonomy-plan.md, AUT-03: the same list with a folder for each slice. The main folder's file is the one that counts, and so is the count.

const FILES = (id) => (id === 'SL-006' ? { 'migrations/SL-006.sql': 'a\n', 'tests/SL-006.test.ts': 'a\n' } : code(id));
const command = (label) => label.split(' — ').at(-1).split(' ').slice(1);

/** The list handed over and committed, and a folder for each of `ids`. */
function folders(t, { stop = 2, ids = ALL, list = ALL, ...options } = {}) {
  const p = free(t, options);
  p.hand(list, stop);
  p.commit = (text) => {
    git(p.dir, 'add', '-A');
    git(p.dir, 'commit', '-qm', text);
  };
  p.commit('chore: a list');
  for (const id of ids) p.ok('parallel', 'start', id);
  const made = Object.fromEntries(ids.map((id) => [id, p.folder(id)]));
  p.in = (id, ...args) => ppc(made[id], ...args);
  p.starts = (id) => {
    const r = p.in(id, 'start', id);
    assert.equal(r.status, 0, r.stderr);
  };
  p.refuses = (id, pattern) => {
    const r = p.in(id, 'start', id);
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, pattern);
    assert.equal(p.there(id).status, 'planned');
  };
  p.closes = (id, options = {}) => close(made[id], id, FILES(id), { started: true, ...options });
  p.there = (id) => loadProject(made[id]).slices.find((s) => s.data.id === id).data;
  p.nextIn = (id) => JSON.parse(p.in(id, 'next', '--json').stdout);
  return p;
}

test('each slice starts in its own folder without being asked, and the stop counts all of them', (t) => {
  const p = folders(t);
  assert.equal(p.nextIn('SL-003').command, 'ppc start SL-003');
  p.starts('SL-003');
  assert.deepEqual([p.there('SL-003').approved_by, p.there('SL-003').approved_under], ['Owner', 'DEL-001']);
  p.starts('SL-004');
  p.refuses('SL-006', /another one is being built|wait/);
  const done = p.closes('SL-003');
  assert.equal(done.delegated.done, 1);
  p.refuses('SL-006', /1 waits for the person to look/);
  assert.match(p.next().delegated.line, /1 of 3 done · 1 waits for you to look/);
  p.closes('SL-004');
  assert.equal(p.next().kind, 'decision');
  assert.equal(p.next().command, 'ppc ask delegate');
  // joined, it is counted once
  p.ok('parallel', 'finish', 'SL-003');
  assert.deepEqual(p.next().delegated.waiting.map((s) => s.id), ['SL-003', 'SL-004']);
  assert.match(p.nextIn('SL-006').what, /main folder|chat of/);
  assert.doesNotMatch(p.nextIn('SL-006').command, /approve|start/);
});

test('looking at them from the main folder reaches the folder of the one not joined yet, and it goes on', (t) => {
  const p = folders(t);
  p.starts('SL-003');
  p.closes('SL-003');
  p.starts('SL-004');
  p.closes('SL-004');
  p.ok('parallel', 'finish', 'SL-003');
  const q = p.ask();
  assert.match(q.explain, /app-SL-004/, 'where to look at it');
  const r = JSON.parse(p.ok(...command(q.questions[0].options[0].label), '--by', 'Owner'));
  assert.equal(p.there('SL-004').glanced_by, 'Owner');
  assert.equal(p.slice('SL-003').glanced_by, 'Owner');
  assert.equal(p.slice('SL-004').glanced_by, undefined, 'the copy of the main folder is not touched');
  assert.match(r.commit, /app-SL-004/);
  p.starts('SL-006');
  assert.deepEqual(errors(p.folder('SL-004')), []);
});

test('the branch of a slice gives itself no permission, and cannot bring one in', (t) => {
  const p = folders(t, { ids: ['SL-003'], list: ['SL-004', 'SL-006'] });
  const file = join(p.folder('SL-003'), FILE);
  // with the right hash of its own text, so that only whose file it is can stop it
  const hash = textOf(loadProject(p.folder('SL-003')).slices.find((s) => s.data.id === 'SL-003'));
  const forged = readFileSync(file, 'utf8').replace(/id: SL-006\n(\s*)text: \w+/, `id: SL-003\n$1text: ${hash}`);
  assert.match(forged, new RegExp(hash));
  writeFileSync(file, forged);
  p.refuses('SL-003', /only a ready slice/);
  p.in('SL-003', 'approve', 'SL-003', '--by', 'Owner');
  p.starts('SL-003');
  p.closes('SL-003');
  p.no(/autonomy\.yaml/, 'parallel', 'finish', 'SL-003');
});

test('what the main folder says now counts in the folders, committed or not, and stopping works from any of them', (t) => {
  const p = folders(t, { stop: 0 });
  p.starts('SL-003');
  const off = p.in('SL-003', 'delegate', '--off');
  assert.equal(off.status, 0, off.stderr);
  assert.ok(p.file().lists[0].stopped_on, 'written in the main folder');
  assert.equal(git(p.folder('SL-003'), 'status', '--porcelain', '--', FILE), '');
  p.refuses('SL-004', /only a ready slice/);
  p.closes('SL-003');
  p.ok('parallel', 'finish', 'SL-003');
});

test('an answer that lets more start is given in the main folder only', (t) => {
  const p = folders(t, { ids: ['SL-003'] });
  for (const args of [['--go-on'], ['--offer', 'on'], ['SL-004', 'SL-006', '--no-stop']]) {
    const r = p.in('SL-003', 'delegate', ...args, '--by', 'Owner');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /main folder/);
  }
});

test('two chats that want the last place at the same time: one gets it', async (t) => {
  const p = folders(t, { stop: 1 });
  const run = (id) => new Promise((done) => {
    const c = spawn('node', [CLI, 'start', id], { cwd: p.folder(id) });
    let err = '';
    c.stderr.on('data', (d) => { err += d; });
    c.on('exit', (status) => done({ status, err }));
  });
  const ended = await Promise.all(ALL.map(run));
  assert.equal(ended.filter((r) => r.status === 0).length, 1, JSON.stringify(ended));
  for (const r of ended.filter((x) => x.status !== 0)) assert.match(r.err, /another one is being built/);
  assert.equal(ALL.filter((id) => p.there(id).status === 'in_progress').length, 1);
});

test('a program that died while it had the turn does not block the next one', (t) => {
  const p = folders(t, { ids: ['SL-003'] });
  mkdirSync(join(p.dir, '.git/sddpp'), { recursive: true });
  writeFileSync(join(p.dir, '.git/sddpp/delegate.lock'), '999999 never');
  p.starts('SL-003');
});

test('the one inbox asks for the look once, and not for each slice that waits for it', (t) => {
  const p = folders(t, { stop: 1 });
  const all = () => ppc(p.dir, 'inbox', '--all').stdout;
  assert.doesNotMatch(all(), /approve it to start/);
  p.starts('SL-003');
  p.closes('SL-003');
  assert.doesNotMatch(all(), /approve it to start/);
  const { questions, read } = JSON.parse(p.ok('ask', 'inbox', '--all'));
  const mine = questions.filter((q) => q.options.some((o) => / ppc delegate /.test(o.label)));
  assert.equal(mine.length, 1);
  assert.equal(mine[0].header, 'Look', 'the name of the command says nothing to the person');
  assert.ok(read.includes('ppc ask delegate'));
  // one whose text changed is asked in its folder, as always
  const file = join(p.folder('SL-004'), '.sddpp/slices', p.path('SL-004').split('/').at(-1));
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^## Behavior$/m, '## Behavior\n\nAnd more.'));
  assert.match(all(), /Read SL-004/);
  p.ok(...command(mine[0].options[0].label));
  p.starts('SL-006');
});

test('debt decided in the main folder counts in the folders made before', (t) => {
  const p = folders(t);
  const debt = join(p.dir, '.sddpp/debt.yaml');
  const before = readFileSync(debt, 'utf8').trimEnd();
  const heavy = (status) => writeFileSync(debt, `${before}
  - id: DEBT-BE-009
    component: backend
    title: A bad request stops the server
    description: No error handling.
    kind: design
    origin: { type: slice, ref: SL-002 }
    created: 2026-12-01
    proposed_by: ai
    cost_of_delay: { level: medium, rationale: It stops the app. }
    trigger: When SL-004 touches it.
    ${status}
`);
  // it came to the main folder after the folder of SL-004 was made: it counts there too
  heavy('status: proposed');
  p.commit('chore: a debt');
  p.refuses('SL-004', /DEBT-BE-009/);
  const asked = JSON.parse(p.ok('ask', 'inbox', '--all')).questions.find((q) => q.options.some((o) => o.label.includes('ppc approve SL-004')));
  assert.match(asked.question, /was in your list, but there is debt that matters where it works \(DEBT-BE-009/);
  // the folder has the copy that waits, and the main folder the decision
  git(p.folder('SL-004'), 'merge', '-q', 'main');
  p.ok('approve', 'DEBT-BE-009', '--accept', 'accepted in the panel', '--by', 'Owner');
  p.commit('chore: record decisions');
  assert.equal(p.nextIn('SL-004').command, 'ppc start SL-004');
  p.starts('SL-004');
});

test('no more folders are offered than the stop leaves room for', (t) => {
  const p = folders(t, { stop: 2, ids: [] });
  assert.deepEqual(p.next().parallel.group, ['SL-003', 'SL-004']);
  p.ok('parallel', 'start', 'SL-003', 'SL-004');
  assert.equal(p.next().parallel?.group, undefined);
});

test('small debt written down in a folder arrives with the join, and is asked once', (t) => {
  const p = folders(t, { stop: 1, ids: ['SL-003'] });
  p.starts('SL-003');
  const file = join(p.folder('SL-003'), '.sddpp/debt.yaml');
  writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}
  - id: DEBT-FE-009
    component: frontend
    title: A small thing left
    description: Something that works and could be tidier the next time.
    kind: design
    origin: { type: slice, ref: SL-003 }
    created: 2026-12-31
    proposed_by: ai
    cost_of_delay: { level: low, rationale: It costs the same later as now. }
    trigger: The next time this part is changed.
    status: proposed
`);
  assert.deepEqual(p.closes('SL-003', { debts: ['DEBT-FE-009'] }).noted, ['DEBT-FE-009']);
  p.ok('parallel', 'finish', 'SL-003');
  assert.equal(p.next().inbox.items.filter((i) => i.decision.type === 'smalldebt').length, 1);
});
