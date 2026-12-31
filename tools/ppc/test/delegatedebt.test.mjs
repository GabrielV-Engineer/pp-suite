import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { validateModel } from '../src/validate.mjs';
import { close, errors } from './joinproject.mjs';
import { ALL, free } from './delegateproject.mjs';

// docs/autonomy-plan.md, AUT-02: the small debt of a list is written down without asking, and one question at the end settles all of it.

const FILES = { 'SL-003': 'public/a.ts', 'SL-004': 'src/a.ts', 'SL-006': 'migrations/a.sql' };
const labels = (q) => q.questions[0].options.map((o) => o.label);
const command = (label) => label.split(' — ').at(-1).split(' ').slice(1);

/** A free project whose `leave` closes a slice that proposes one debt. */
function project(t) {
  const p = free(t);
  p.debt = (id) => loadProject(p.dir).debt.flatMap((d) => d.data.entries).find((e) => e.id === id);
  p.propose = (id, slice, { component = 'frontend', level = 'low', kind = 'design', origin = 'slice' } = {}) => {
    const file = join(p.dir, '.sddpp/debt.yaml');
    writeFileSync(file, `${readFileSync(file, 'utf8').trimEnd()}
  - id: ${id}
    component: ${component}
    title: A small thing left by ${slice}
    description: Something that works and could be tidier the next time somebody is there.
    kind: ${kind}
    origin:
      type: ${origin}
      ref: ${slice}
    created: 2026-12-31
    proposed_by: ai
    cost_of_delay:
      level: ${level}
      rationale: It costs the same to fix it later as now.
    trigger: The next time this part is changed.
    status: proposed
`);
  };
  p.leave = (slice, ...debts) => {
    p.ok('start', slice);
    for (const [id, options] of debts) p.propose(id, slice, options);
    return close(p.dir, slice, { [FILES[slice]]: 'a\n', [`tests/${slice}.test.ts`]: 'a\n' }, { started: true, debts: debts.map(([id]) => id) });
  };
  return p;
}
const small = ['DEBT-FE-009'];
const inBackend = ['DEBT-BE-009', { component: 'backend' }];

test('small debt of a slice of the list is written down under the list, in nobody\'s name', (t) => {
  const p = project(t);
  assert.match(p.ask().explain, /Small debt is written down, and you see it at the end/);
  p.hand();
  const done = p.leave('SL-003', small);
  assert.deepEqual(done.noted, ['DEBT-FE-009']);
  const e = p.debt('DEBT-FE-009');
  assert.equal(e.status, 'open');
  assert.equal(e.settled_by_rule, 'DEL-001');
  assert.equal(e.approved_by, undefined);
  assert.deepEqual(errors(p.dir), []);
  assert.equal(p.next().command, 'ppc start SL-004');
  assert.equal(p.next().inbox.items.some((i) => i.decision.type === 'smalldebt'), false, 'not while it builds');
});

test('what is not small is still asked: security, medium cost, an origin that is not the slice, or with a list turned off', (t) => {
  const p = project(t);
  p.hand(ALL, 0);
  const done = p.leave('SL-003', ['DEBT-FE-009', { kind: 'security' }], ['DEBT-FE-010', { level: 'medium' }], ['DEBT-FE-011', { origin: 'shortcut' }]);
  assert.equal(done.noted, undefined);
  for (const id of ['DEBT-FE-009', 'DEBT-FE-010', 'DEBT-FE-011']) assert.equal(p.debt(id).status, 'proposed', id);
  p.ok('delegate', '--go-on', 'SL-003', '--by', 'Owner');
  p.ok('approve', 'DEBT-FE-010', '--drop', '--by', 'Owner');
  p.ok('start', 'SL-004');
  p.ok('delegate', '--off');
  p.propose(inBackend[0], 'SL-004', inBackend[1]);
  close(p.dir, 'SL-004', { 'src/a.ts': 'a\n', 'tests/b.test.ts': 'a\n' }, { started: true, debts: ['DEBT-BE-009'] });
  assert.equal(p.debt('DEBT-BE-009').status, 'proposed');
});

test('a cost that was higher in the last commit is asked, whatever it says now', (t) => {
  const p = project(t);
  p.hand();
  p.ok('start', 'SL-003');
  p.propose('DEBT-FE-009', 'SL-003', { level: 'high' });
  const file = join(p.dir, '.sddpp/debt.yaml');
  p.git('add', '.sddpp/debt.yaml');
  p.git('commit', '-qm', 'chore: propose debt');
  const text = readFileSync(file, 'utf8');
  const at = text.indexOf('DEBT-FE-009');
  writeFileSync(file, text.slice(0, at) + text.slice(at).replace('level: high', 'level: low'));
  close(p.dir, 'SL-003', { 'public/a.ts': 'a\n', 'tests/a.test.ts': 'a\n' }, { started: true, debts: ['DEBT-FE-009'] });
  assert.equal(p.debt('DEBT-FE-009').status, 'proposed');
});

test('the preference turns it off, and turning it on again is the person\'s', (t) => {
  const p = project(t);
  p.ok('delegate', '--small-debt', 'off');
  assert.match(p.ask().explain, /all debt/);
  p.hand();
  p.leave('SL-003', small);
  assert.equal(p.debt('DEBT-FE-009').status, 'proposed');
  p.ok('delegate', '--small-debt', 'on', '--by', 'Owner');
  p.leave('SL-004', inBackend);
  assert.equal(p.debt('DEBT-BE-009').status, 'open');
});

test('at the stop one question settles all of it: paid in a slice that touches it, or left on the list', (t) => {
  const p = project(t);
  p.hand();
  p.leave('SL-003', small);
  p.leave('SL-004', inBackend);
  assert.match(p.next().delegated.line, /2 small debts written down/);
  assert.equal(p.next().inbox.items.filter((i) => i.decision.type === 'smalldebt').length, 1);
  p.edit('SL-006', /^components: .*$/m, 'components: [backend, database]');
  const q = JSON.parse(p.ok('ask', 'small-debt'));
  assert.equal(q.questions.length, 1);
  assert.match(q.questions[0].question, /2 small debts[\s\S]*A small thing left by SL-003[\s\S]*A small thing left by SL-004/);
  const all = labels(q);
  assert.match(all[0], /^Leave them on the list — ppc delegate --keep-debt DEBT-BE-009 DEBT-FE-009$|^Leave them on the list — ppc delegate --keep-debt DEBT-FE-009 DEBT-BE-009$/);
  const pay = all.find((l) => /pay-debt/.test(l));
  assert.match(pay, /--pay-debt SL-\d+ DEBT/);
  assert.ok(all.some((l) => l === 'I decide them one by one'));
  p.ok(...command(pay), '--by', 'Owner');
  const paid = ['DEBT-FE-009', 'DEBT-BE-009'].map(p.debt).filter((e) => e.status === 'scheduled');
  assert.ok(paid.length);
  for (const e of paid) assert.deepEqual([e.approved_by, e.settled_by_rule], ['Owner', undefined]);
  const left = p.ppc('ask', 'small-debt');
  if (left.status === 0) p.ok(...command(labels(JSON.parse(left.stdout))[0]), '--by', 'Owner');
  assert.equal(p.next().inbox.items.some((i) => i.decision.type === 'smalldebt'), false);
  assert.deepEqual(errors(p.dir), []);
});

test('one by one works too, and nobody else schedules what the person has not seen', (t) => {
  const p = project(t);
  p.hand();
  p.leave('SL-003', small);
  p.no(/has not seen/, 'schedule-debt', 'DEBT-FE-009', '--slice', 'SL-005');
  p.ok('approve', 'DEBT-FE-009', '--by', 'Owner');
  assert.deepEqual([p.debt('DEBT-FE-009').approved_by, p.debt('DEBT-FE-009').settled_by_rule], ['Owner', undefined]);
  p.leave('SL-004', inBackend);
  p.ok('approve', 'DEBT-BE-009', '--drop', '--by', 'Owner');
  assert.equal(p.debt('DEBT-BE-009').settled_by_rule, undefined);
  assert.deepEqual(errors(p.dir), []);
});

test('approving the slice that pays it is a decision on it too', (t) => {
  const p = project(t);
  p.hand(['SL-003', 'SL-004']);
  p.leave('SL-003', small);
  p.edit('SL-006', /^components: .*$/m, 'components: [frontend, database]');
  p.ok('approve', 'SL-006', '--pays', 'DEBT-FE-009', '--by', 'Owner');
  const e = p.debt('DEBT-FE-009');
  assert.deepEqual([e.status, e.approved_by, e.settled_by_rule], ['scheduled', 'Owner', undefined]);
});

test('naming debt that does not wait is refused', (t) => {
  const p = project(t);
  p.hand();
  p.leave('SL-003', small);
  p.no(/DEBT-BE-001/, 'delegate', '--keep-debt', 'DEBT-BE-001', '--by', 'Owner');
  p.no(/which/, 'delegate', '--keep-debt', '--by', 'Owner');
  p.no(/does not touch/, 'delegate', '--pay-debt', 'SL-006', 'DEBT-FE-009', '--by', 'Owner');
});

test('the end says how much was written down', (t) => {
  const p = project(t);
  p.hand(['SL-003', 'SL-004'], 0);
  p.leave('SL-003', small);
  p.leave('SL-004');
  assert.match(p.next().delegated.line, /The 2 slices are built\. 2 wait for you to look\. 1 small debt was written down without asking you\. Nothing was deployed/);
});

test('the contract refuses a debt settled under a list that does not have its slice, or about security', (t) => {
  const p = project(t);
  p.hand(['SL-003', 'SL-004']);
  const found = () => validateModel(loadProject(p.dir)).filter((f) => f.rule === 'L07');
  p.propose('DEBT-FE-009', 'SL-003');
  const file = join(p.dir, '.sddpp/debt.yaml');
  const base = readFileSync(file, 'utf8');
  const at = base.indexOf('DEBT-FE-009');
  const put = (edit) => writeFileSync(file, base.slice(0, at) + edit(base.slice(at).replace('status: proposed', 'status: open\n    settled_by_rule: DEL-001')));
  put((x) => x);
  assert.deepEqual(found(), []);
  put((x) => x.replace('ref: SL-003', 'ref: SL-006'));
  assert.equal(found()[0].severity, 'error');
  put((x) => x.replace('kind: design', 'kind: security'));
  assert.equal(found()[0].severity, 'error');
  put((x) => x.replace('level: low', 'level: high'));
  assert.equal(found()[0].severity, 'warning');
});
