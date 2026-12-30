import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { validateModel, designFindings, RULES } from '../src/validate.mjs';
import { decideAddition, LifecycleError } from '../src/lifecycle.mjs';
import { renderAdditions } from '../src/additions.mjs';
import { CLI, EXAMPLE, repo } from './helpers.mjs';

const addition = (over = {}) => ({
  id: 'ADD-001',
  what: 'A recoverable delete: the row stays in the file',
  origin: 'stronger_than_asked',
  cost: 'A column, a filter in every query, a migration and one decision',
  if_cut: 'A mistaken delete cannot be undone',
  later: { effort: 'needs_migration', revisit_when: 'The owner deletes something by mistake twice' },
  recommendation: { action: 'cut', reason: 'The person only said "maybe delete"' },
  affects: ['CAP-004'],
  decision: 'pending',
  ...over,
});

const withAdditions = (list, { planned = false } = {}) => {
  const m = loadProject(EXAMPLE);
  m.additions = { file: '.architect/additions.yaml', data: { additions: list } };
  if (!planned) m.slices = [];
  return m;
};
const run = (m) => {
  const found = validateModel(m);
  for (const f of found) assert.ok(f.rule in RULES, `rule ${f.rule} is not in RULES`);
  return found;
};
const has = (found, rule, severity) => found.some((f) => f.rule === rule && (!severity || f.severity === severity));

// ── the file and its schema ──────────────────────────────────────
test('additions: a well-formed file adds no findings of its own', () => {
  const found = run(withAdditions([addition()])).filter((f) => f.file === '.architect/additions.yaml');
  assert.deepEqual(found.filter((f) => f.severity === 'error'), []);
});

test('additions: the file is optional', () => {
  const m = loadProject(EXAMPLE);
  assert.equal(m.additions ?? null, null);
  assert.ok(!run(m).some((f) => f.file === '.architect/additions.yaml'));
});

test('SCHEMA: an unknown field, a bad origin, or a decision without who made it is rejected', () => {
  assert.ok(has(run(withAdditions([addition({ surprise: 1 })])), 'SCHEMA', 'error'));
  assert.ok(has(run(withAdditions([addition({ origin: 'because' })])), 'SCHEMA', 'error'));
  assert.ok(has(run(withAdditions([addition({ decision: 'keep', reason: 'I like it' })])), 'SCHEMA', 'error'), 'keep needs decided_by');
  assert.ok(has(run(withAdditions([addition({ decision: 'keep', decided_by: 'owner' })])), 'SCHEMA', 'error'), 'keep needs a reason');
  assert.ok(has(run(withAdditions([addition({ decision: 'cut', decided_by: 'owner' })])), 'SCHEMA', 'error'), 'cut needs the non-goal it becomes');
});

// ── X01: undecided additions hold up planning ────────────────────
test('X01: an undecided addition is a warning while the design is drafted, and an error once slices exist', () => {
  assert.ok(has(run(withAdditions([addition()])), 'X01', 'warning'));
  assert.ok(!has(run(withAdditions([addition()])), 'X01', 'error'));
  assert.ok(has(run(withAdditions([addition()], { planned: true })), 'X01', 'error'));
});

// ── X04, X02, X03: a cut has to be carried out ───────────────────
const cut = (over = {}) => addition({ decision: 'cut', decided_by: 'owner', non_goal: 'A recoverable delete', ...over });

test('X04: a decided cut that was not applied is a warning, and an error once slices exist', () => {
  assert.ok(has(run(withAdditions([cut()])), 'X04', 'warning'));
  assert.ok(has(run(withAdditions([cut()], { planned: true })), 'X04', 'error'));
});

test('X02: an applied cut leaves nothing standing that only the addition justified', () => {
  const standing = withAdditions([cut({ applied: true })]);
  assert.ok(has(run(standing), 'X02', 'error')); // CAP-004 is still in the blueprint
  const gone = withAdditions([cut({ applied: true })]);
  gone.blueprint.data.capabilities = gone.blueprint.data.capabilities.filter((c) => c.id !== 'CAP-004');
  assert.ok(!has(run(gone), 'X02'));
});

test('X02: a decision that is still standing is found too', () => {
  const m = withAdditions([cut({ applied: true, affects: ['ADR-0001'] })]);
  assert.ok(m.adrs.some((a) => a.data.id === 'ADR-0001'), 'the example has ADR-0001');
  assert.ok(has(run(m), 'X02', 'error'));
});

// ── a cut that a later design change brings back ─────────────────
// Found in the deploy pilot: a health check cut from the first version could never enter the design again, not even through a change
// request the person accepted, because X03 went on asking for its non-goal and a decided addition cannot be decided again.
const withRequest = (over, status) => {
  const m = withAdditions([cut({ applied: true, affects: ['CAP-001'], restored_by: 'CR-0001', ...over })]);
  m.changeRequests = status ? [{ file: '.sddpp/change-requests/CR-0001-x.md', data: { id: 'CR-0001', title: 'Bring it back', status, raised_by: 'design', blueprint_revision: 1, affects: {}, decided_by: 'owner' } }] : [];
  return m;
};

test('restored_by: a cut brought back by a change request a person accepted asks for no non-goal and may be in the design', () => {
  for (const status of ['accepted', 'applied']) {
    const found = run(withRequest({}, status));
    for (const rule of ['X02', 'X03', 'X05', 'SCHEMA']) assert.ok(!found.some((f) => f.rule === rule && f.file === '.architect/additions.yaml'), `${status}: ${rule}`);
  }
});

test('restored_by: what comes back may have other ids than what was cut', () => {
  assert.ok(!has(run(withRequest({ affects: ['CAP-099'] }, 'applied')), 'X05'));
});

test('X05: restored_by names a change request that exists and that a person accepted', () => {
  assert.ok(has(run(withRequest({}, null)), 'X05', 'error'), 'no such request');
  assert.ok(has(run(withRequest({}, 'open')), 'X05', 'error'), 'nobody accepted it yet');
  assert.ok(has(run(withRequest({}, 'rejected')), 'X05', 'error'), 'a person said no');
});

test('X02, X03: a restored_by nobody accepted does not lift the cut', () => {
  const found = run(withRequest({}, 'open'));
  assert.ok(has(found, 'X02', 'error'));
  assert.ok(has(found, 'X03', 'error'));
});

test('SCHEMA: only an applied cut can be brought back', () => {
  assert.ok(has(run(withAdditions([addition({ restored_by: 'CR-0001' })])), 'SCHEMA', 'error'), 'pending');
  assert.ok(has(run(withAdditions([cut({ applied: false, restored_by: 'CR-0001' })])), 'SCHEMA', 'error'), 'the cut was never applied');
});

test('X03: an applied cut must appear among the non-goals', () => {
  const m = withAdditions([cut({ applied: true, affects: [] })]);
  assert.ok(has(run(m), 'X03', 'error'));
  m.blueprint.data.non_goals.push('A recoverable delete');
  assert.ok(!has(run(m), 'X03'));
});

// ── X05: what an addition points at must exist ───────────────────
test('X05: an undecided or kept addition must point at things that exist, and ids are unique', () => {
  assert.ok(has(run(withAdditions([addition({ affects: ['CAP-099'] })])), 'X05', 'error'));
  assert.ok(has(run(withAdditions([addition(), addition()])), 'X05', 'error'));
  assert.ok(!has(run(withAdditions([addition()])), 'X05'));
});

test('the design-only check includes these rules', () => {
  const found = designFindings(run(withAdditions([addition()])));
  assert.ok(found.some((f) => f.rule === 'X01'));
});

// ── the loader ───────────────────────────────────────────────────
test('the loader reads .architect/additions.yaml, and reports a broken one', (t) => {
  const r = repo(t);
  r.write({ '.architect/additions.yaml': 'additions: []\n' });
  assert.deepEqual(loadProject(r.dir).additions.data, { additions: [] });
  r.write({ '.architect/additions.yaml': 'additions: [unclosed\n' });
  assert.ok(loadProject(r.dir).errors.some((e) => e.rule === 'PARSE' && e.file === '.architect/additions.yaml'));
});

// ── the human decision ───────────────────────────────────────────
// no git identity from the machine: the repository's own configuration is all there is
const NO_GIT_NAME = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const yamlOf = (list) => `additions:\n${list.map((a) => `  - ${JSON.stringify(a)}`).join('\n')}\n`;
const read = (dir) => readFileSync(join(dir, '.architect/additions.yaml'), 'utf8');
const entryOf = (dir, id) => loadProject(dir).additions.data.additions.find((a) => a.id === id);
const fails = (fn, pattern) => assert.throws(fn, (e) => e instanceof LifecycleError && pattern.test(e.message));
const setup = (t, list) => {
  const r = repo(t);
  r.write({ '.architect/additions.yaml': yamlOf(list) });
  return r;
};

test('decide-addition: records a keep with who and why', (t) => {
  const { dir } = setup(t, [addition({ id: 'ADD-001' })]);
  assert.deepEqual(decideAddition(dir, 'ADD-001', { decision: 'keep', by: 'owner', reason: 'I want to undo mistakes' }), { addition: 'ADD-001', decision: 'keep' });
  assert.equal(entryOf(dir, 'ADD-001').decision, 'keep');
  assert.equal(entryOf(dir, 'ADD-001').decided_by, 'owner');
  assert.equal(entryOf(dir, 'ADD-001').reason, 'I want to undo mistakes');
});

test('decide-addition: a cut records the non-goal it becomes, from the recommendation text when none is given', (t) => {
  const { dir } = setup(t, [addition({ id: 'ADD-001', non_goal: 'A recoverable delete' })]);
  decideAddition(dir, 'ADD-001', { decision: 'cut', by: 'owner' });
  const e = entryOf(dir, 'ADD-001');
  assert.equal(e.decision, 'cut');
  assert.equal(e.non_goal, 'A recoverable delete');
  assert.ok(!e.applied);
});

test('decide-addition: refuses without a name, for an unknown or already decided addition, and for a keep without a reason', (t) => {
  const { dir } = setup(t, [addition({ id: 'ADD-001' }), addition({ id: 'ADD-002', decision: 'keep', decided_by: 'o', reason: 'because' })]);
  const before = read(dir);
  fails(() => decideAddition(dir, 'ADD-001', { decision: 'keep', reason: 'x'.repeat(8) }), /--by/);
  fails(() => decideAddition(dir, 'ADD-099', { decision: 'cut', by: 'o' }), /unknown addition/);
  fails(() => decideAddition(dir, 'ADD-002', { decision: 'cut', by: 'o' }), /already decided/);
  fails(() => decideAddition(dir, 'ADD-001', { decision: 'keep', by: 'o' }), /reason/);
  fails(() => decideAddition(dir, 'ADD-001', { decision: 'maybe', by: 'o' }), /keep or cut/);
  assert.equal(read(dir), before);
});

test('decide-addition: --accept-recommended decides every pending addition the way it was recommended', (t) => {
  const { dir } = setup(t, [
    addition({ id: 'ADD-001', non_goal: 'A recoverable delete' }),
    addition({ id: 'ADD-002', recommendation: { action: 'keep', reason: 'The skeleton needs a health route' }, affects: [] }),
    addition({ id: 'ADD-003', recommendation: { action: 'decide', reason: 'Changing framework is a redesign' }, affects: [] }),
  ]);
  const result = decideAddition(dir, null, { acceptRecommended: true, by: 'owner' });
  assert.deepEqual(result.decided, { 'ADD-001': 'cut', 'ADD-002': 'keep' });
  assert.deepEqual(result.left_to_the_person, ['ADD-003']);
  assert.equal(entryOf(dir, 'ADD-003').decision, 'pending');
});

test('CLI: decide-addition works from the command line, and needs a name', (t) => {
  const r = setup(t, [addition({ id: 'ADD-001', non_goal: 'A recoverable delete' })]);
  const { dir } = r;
  const run = (...args) => spawnSync('node', [CLI, ...args, dir], { encoding: 'utf8', env: NO_GIT_NAME });
  r.git('config', '--unset', 'user.name');
  assert.equal(run('decide-addition', 'ADD-001', '--cut').status, 1, 'no --by and no git user.name');
  assert.equal(run('decide-addition', 'ADD-001', '--cut', '--by', 'owner').status, 0);
  assert.equal(entryOf(dir, 'ADD-001').decision, 'cut');
  writeFileSync(join(dir, '.architect/additions.yaml'), yamlOf([addition({ id: 'ADD-001', non_goal: 'A recoverable delete' })]));
  assert.equal(run('decide-addition', '--accept-recommended', '--by', 'owner').status, 0);
  assert.equal(entryOf(dir, 'ADD-001').decision, 'cut');
});

// ── overlapping additions are decided together ───────────────────
test('SCHEMA: overlaps lists addition ids', () => {
  assert.ok(!has(run(withAdditions([addition({ overlaps: ['ADD-002'] }), addition({ id: 'ADD-002', affects: [] })])), 'SCHEMA'));
  assert.ok(has(run(withAdditions([addition({ overlaps: ['dark'] })])), 'SCHEMA', 'error'));
  assert.ok(has(run(withAdditions([addition({ overlaps: ['ADD-002', 'ADD-002'] })])), 'SCHEMA', 'error'));
});

test('X05: an overlap must point at another addition that exists', () => {
  assert.ok(has(run(withAdditions([addition({ overlaps: ['ADD-009'] })])), 'X05', 'error'));
  assert.ok(has(run(withAdditions([addition({ overlaps: ['ADD-001'] })])), 'X05', 'error'), 'not itself');
  assert.ok(!has(run(withAdditions([addition({ overlaps: ['ADD-002'] }), addition({ id: 'ADD-002', affects: [] })])), 'X05'));
});

const pair = (a = {}, b = {}) => [addition({ id: 'ADD-001', non_goal: 'No dark appearance', overlaps: ['ADD-002'], ...a }), addition({ id: 'ADD-002', affects: [], non_goal: 'No numeric accessibility targets', ...b })];
const decidedOf = (dir) => Object.fromEntries(loadProject(dir).additions.data.additions.map((a) => [a.id, a.decision]));

test('decide-addition: refuses to decide one addition while one that overlaps it is undecided, and says how', (t) => {
  const { dir } = setup(t, pair());
  const before = read(dir);
  fails(() => decideAddition(dir, 'ADD-001', { decision: 'cut', by: 'owner' }), /ADD-002.*together|together.*ADD-002/s);
  fails(() => decideAddition(dir, 'ADD-002', { decision: 'cut', by: 'owner' }), /ADD-001/);
  assert.equal(read(dir), before);
});

test('decide-addition: several ids are decided in one go, the same way', (t) => {
  const { dir } = setup(t, pair());
  assert.deepEqual(decideAddition(dir, ['ADD-001', 'ADD-002'], { decision: 'cut', by: 'owner' }), { additions: ['ADD-001', 'ADD-002'], decision: 'cut' });
  assert.deepEqual(decidedOf(dir), { 'ADD-001': 'cut', 'ADD-002': 'cut' });
  assert.equal(entryOf(dir, 'ADD-002').decided_by, 'owner');
});

test('decide-addition: --alone decides one on purpose', (t) => {
  const { dir } = setup(t, pair());
  decideAddition(dir, 'ADD-001', { decision: 'cut', by: 'owner', alone: true });
  assert.deepEqual(decidedOf(dir), { 'ADD-001': 'cut', 'ADD-002': 'pending' });
});

test('decide-addition: an overlap that is already decided does not hold the other back', (t) => {
  const { dir } = setup(t, pair({}, { decision: 'keep', decided_by: 'owner', reason: 'Baseline practice stays' }));
  decideAddition(dir, 'ADD-001', { decision: 'cut', by: 'owner' });
  assert.equal(decidedOf(dir)['ADD-001'], 'cut');
});

test('decide-addition: overlaps count in both directions and through a third addition', (t) => {
  const list = [
    addition({ id: 'ADD-001', non_goal: 'No dark appearance' }),
    addition({ id: 'ADD-002', affects: [], non_goal: 'No accessibility numbers', overlaps: ['ADD-001'] }),
    addition({ id: 'ADD-003', affects: [], non_goal: 'No contrast tests', overlaps: ['ADD-002'] }),
  ];
  const { dir } = setup(t, list);
  fails(() => decideAddition(dir, 'ADD-001', { decision: 'cut', by: 'o' }), /ADD-002/); // listed only on ADD-002
  fails(() => decideAddition(dir, ['ADD-001', 'ADD-002'], { decision: 'cut', by: 'o' }), /ADD-003/); // reached through ADD-002
  decideAddition(dir, ['ADD-001', 'ADD-002', 'ADD-003'], { decision: 'cut', by: 'o' });
  assert.deepEqual(decidedOf(dir), { 'ADD-001': 'cut', 'ADD-002': 'cut', 'ADD-003': 'cut' });
});

test('decide-addition: keeping several needs the reason once, and a failure changes nothing', (t) => {
  const { dir } = setup(t, pair());
  const before = read(dir);
  fails(() => decideAddition(dir, ['ADD-001', 'ADD-002'], { decision: 'keep', by: 'o' }), /reason/);
  fails(() => decideAddition(dir, ['ADD-001', 'ADD-099'], { decision: 'cut', by: 'o' }), /unknown addition ADD-099/);
  assert.equal(read(dir), before);
  decideAddition(dir, ['ADD-001', 'ADD-002'], { decision: 'keep', by: 'o', reason: 'Both stay' });
  assert.equal(entryOf(dir, 'ADD-002').reason, 'Both stay');
});

test('--accept-recommended: a group is decided only when its members were recommended the same way', (t) => {
  const same = setup(t, pair({ recommendation: { action: 'cut', reason: 'Nobody asked' } }, { recommendation: { action: 'cut', reason: 'Nobody asked' } }));
  assert.deepEqual(decideAddition(same.dir, null, { acceptRecommended: true, by: 'o' }).decided, { 'ADD-001': 'cut', 'ADD-002': 'cut' });
  const mixed = setup(t, pair({ recommendation: { action: 'cut', reason: 'Nobody asked' } }, { recommendation: { action: 'decide', reason: 'A matter of values' } }));
  const result = decideAddition(mixed.dir, null, { acceptRecommended: true, by: 'o' });
  assert.deepEqual(result.decided, {});
  assert.deepEqual(result.left_to_the_person.sort(), ['ADD-001', 'ADD-002']);
  assert.deepEqual(decidedOf(mixed.dir), { 'ADD-001': 'pending', 'ADD-002': 'pending' });
});

test('CLI: decide-addition takes several ids and --alone', (t) => {
  const { dir } = setup(t, pair());
  const cli = (...args) => spawnSync('node', [CLI, 'decide-addition', ...args], { encoding: 'utf8' });
  const refused = cli('ADD-001', '--cut', '--by', 'o', dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /ADD-002/);
  const last = cli('ADD-001', 'ADD-002', '--cut', '--by', 'o', dir);
  assert.equal(last.status, 0);
  assert.match(last.stderr, /ppc constitution/, 'after the last decision it says what comes next');
  assert.deepEqual(decidedOf(dir), { 'ADD-001': 'cut', 'ADD-002': 'cut' });
  writeFileSync(join(dir, '.architect/additions.yaml'), yamlOf(pair()));
  assert.equal(cli('ADD-001', '--cut', '--alone', '--by', 'o', dir).status, 0);
});

// ── accept the recommendations and decide the rest in one command ─
// ADD-001 recommended cut, ADD-002 recommended keep, ADD-003 and ADD-004 overlap and are recommended differently,
// ADD-005 is left to the person: the shape of a real design, where most are settled and a few need the person.
const mixed = () => [
  addition({ id: 'ADD-001', non_goal: 'No keyboard shortcuts' }),
  addition({ id: 'ADD-002', affects: [], recommendation: { action: 'keep', reason: 'A skeleton needs a health route' } }),
  addition({ id: 'ADD-003', affects: [], non_goal: 'No focus rules', overlaps: ['ADD-004'] }),
  addition({ id: 'ADD-004', affects: [], recommendation: { action: 'keep', reason: 'Contrast is cheap' }, overlaps: ['ADD-003'] }),
  addition({ id: 'ADD-005', affects: [], recommendation: { action: 'decide', reason: 'A redesign' } }),
];
const batch = (dir, over = {}) => decideAddition(dir, null, { acceptRecommended: true, by: 'owner', ...over });

test('decide-addition: accept the recommendations and decide the rest in the same command', (t) => {
  const { dir } = setup(t, mixed());
  const result = batch(dir, { cut: ['ADD-003', 'ADD-004'], keep: ['ADD-005'], reason: 'The owner needs the redesign later' });
  assert.deepEqual(result.decided, { 'ADD-003': 'cut', 'ADD-004': 'cut', 'ADD-005': 'keep', 'ADD-001': 'cut', 'ADD-002': 'keep' });
  assert.deepEqual(result.left_to_the_person, []);
  assert.deepEqual(decidedOf(dir), { 'ADD-001': 'cut', 'ADD-002': 'keep', 'ADD-003': 'cut', 'ADD-004': 'cut', 'ADD-005': 'keep' });
  assert.equal(entryOf(dir, 'ADD-005').reason, 'The owner needs the redesign later');
  assert.equal(entryOf(dir, 'ADD-005').decided_by, 'owner');
  assert.equal(entryOf(dir, 'ADD-002').reason, 'A skeleton needs a health route', 'a recommendation keeps its own reason');
});

test('decide-addition: a named decision overrides the recommendation', (t) => {
  const { dir } = setup(t, mixed());
  const result = batch(dir, { cut: ['ADD-002'] });
  assert.equal(result.decided['ADD-002'], 'cut');
  assert.deepEqual(result.left_to_the_person, ['ADD-003', 'ADD-004', 'ADD-005'], 'what was not named and not settled stays with the person');
  assert.equal(entryOf(dir, 'ADD-005').decision, 'pending');
});

test('decide-addition: the batch refuses what it cannot do, and then changes nothing', (t) => {
  const { dir } = setup(t, mixed());
  const before = read(dir);
  fails(() => batch(dir, { keep: ['ADD-005'] }), /needs a --reason of at least 5/);
  fails(() => batch(dir, { keep: ['ADD-005'], reason: 'no' }), /needs a --reason of at least 5/);
  fails(() => batch(dir, { cut: ['ADD-099'] }), /unknown addition/);
  fails(() => batch(dir, { cut: ['ADD-001'], keep: ['ADD-001'], reason: 'twice named' }), /ADD-001.*both|both.*ADD-001/s);
  fails(() => batch(dir, { cut: ['ADD-003'] }), /ADD-004/);
  fails(() => decideAddition(dir, null, { cut: ['ADD-001'], by: 'owner' }), /accept-recommended/);
  assert.equal(read(dir), before);
  decideAddition(dir, 'ADD-001', { decision: 'cut', by: 'owner' });
  fails(() => batch(dir, { cut: ['ADD-001'] }), /already decided/);
});

test('decide-addition: an overlapping pair may be split in the batch, because both are named in the same command', (t) => {
  // The first real project: the owner cut the focus rules and kept the contrast target, two additions that overlap
  const { dir } = setup(t, mixed());
  const result = batch(dir, { cut: ['ADD-003'], keep: ['ADD-004'], reason: 'Contrast is cheap and the palette needs it' });
  assert.equal(result.decided['ADD-003'], 'cut');
  assert.equal(result.decided['ADD-004'], 'keep');
  assert.equal(entryOf(dir, 'ADD-004').reason, 'Contrast is cheap and the palette needs it');
  assert.equal(entryOf(dir, 'ADD-005').decision, 'pending');
});

test('CLI: one command accepts the recommendations and decides the rest, with the name from git', (t) => {
  const r = setup(t, mixed());
  const run = (...args) => spawnSync('node', [CLI, 'decide-addition', ...args, r.dir], { encoding: 'utf8', env: NO_GIT_NAME });
  const done = run('--accept-recommended', '--but-cut', 'ADD-003,ADD-004', '--but-keep', 'ADD-005', '--reason', 'Needed for the redesign later');
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(decidedOf(r.dir), { 'ADD-001': 'cut', 'ADD-002': 'keep', 'ADD-003': 'cut', 'ADD-004': 'cut', 'ADD-005': 'keep' });
  assert.equal(entryOf(r.dir, 'ADD-005').decided_by, 'Test', 'the repository\'s git user.name');
  assert.match(done.stderr, /Every addition is decided/);
});

test('CLI: --but-cut and --but-keep need --accept-recommended', (t) => {
  const r = setup(t, mixed());
  const out = spawnSync('node', [CLI, 'decide-addition', '--but-cut', 'ADD-001', r.dir], { encoding: 'utf8', env: NO_GIT_NAME });
  assert.equal(out.status, 1);
  assert.match(out.stderr, /accept-recommended/);
});

// ── reading the additions before deciding ─────────────────────────
const cards = (list) => renderAdditions(list);

test('additions report: what needs the person comes first, then what a recommendation settles', () => {
  const text = cards(mixed());
  assert.match(text, /5 additions: 2 settled by a recommendation, 3 need you/);
  assert.ok(text.indexOf('NEED YOU') < text.indexOf('RECOMMENDED: CUT'), 'need-you section first');
  assert.ok(text.indexOf('RECOMMENDED: CUT') < text.indexOf('RECOMMENDED: KEEP'));
  for (const id of ['ADD-001', 'ADD-002', 'ADD-003', 'ADD-004', 'ADD-005']) assert.match(text, new RegExp(id));
});

test('additions report: each card says what it is, what it costs, what is lost and why it is recommended, in plain words', () => {
  const text = cards([addition({ id: 'ADD-001', origin: 'stronger_than_asked', recommendation: { action: 'cut', reason: 'The person only said "maybe delete"' }, later: { effort: 'needs_migration', revisit_when: 'Two mistaken deletes' } })]);
  assert.match(text, /A recoverable delete: the row stays in the file/);
  assert.match(text, /Costs: +A column, a filter/);
  assert.match(text, /If cut: +A mistaken delete cannot be undone/);
  assert.match(text, /Recommended: +cut .*maybe delete/);
  assert.match(text, /stronger version of what you asked for/);
  assert.match(text, /Later: +needs a migration.*Two mistaken deletes/);
  for (const raw of ['stronger_than_asked', 'needs_migration', 'tool_added', 'implied_by_request', 'not_requested']) assert.doesNotMatch(text, new RegExp(raw));
});

test('additions report: overlapping additions are shown together and say they are decided together', () => {
  const text = cards(mixed());
  assert.match(text, /ADD-003, ADD-004 .*decided together/);
  assert.match(text, /recommended differently/);
  assert.match(text, /ADD-005 .*for the person to decide/);
});

test('additions report: ends with the one command that settles it, built from the same split the command uses', () => {
  const text = cards(mixed());
  assert.match(text, /ppc decide-addition --accept-recommended --but-cut <ids> --but-keep <ids> --reason "<why>"/);
  assert.match(text, /tell your assistant/i);
});

test('additions report: decided ones are listed briefly, and when none is left it points at the next step', () => {
  const list = [addition({ id: 'ADD-001', decision: 'cut', decided_by: 'owner' }), addition({ id: 'ADD-002', affects: [], decision: 'keep', decided_by: 'owner', reason: 'Baseline practice stays' })];
  const text = cards(list);
  assert.match(text, /Every addition is decided/);
  assert.match(text, /DECIDED/);
  assert.match(text, /ADD-001 +cut/);
  assert.match(text, /ADD-002 +keep +Baseline practice stays/);
  assert.match(text, /\/pp-design cuts/);
  assert.doesNotMatch(text, /NEED YOU|ppc decide-addition/);
});

test('CLI: ppc additions prints the report, and says so when there is nothing to review', (t) => {
  const r = setup(t, mixed());
  const out = spawnSync('node', [CLI, 'additions', r.dir], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /5 additions: 2 settled by a recommendation, 3 need you/);
  const none = repo(t);
  const empty = spawnSync('node', [CLI, 'additions', none.dir], { encoding: 'utf8' });
  assert.equal(empty.status, 0);
  assert.match(empty.stdout, /no additions/i);
});
