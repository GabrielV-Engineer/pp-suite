import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { hasTool, readInventory } from '../src/inventory.mjs';
import { loadProject } from '../src/load.mjs';
import { ROLES, rolesFor, toolsFor, toolsIn, toolsLine, undecidedRoles } from '../src/tools.mjs';
import { toolsAccount } from '../src/uses.mjs';
import { validateModel } from '../src/validate.mjs';
import { project } from './settingsproject.mjs';

// docs/tools.md, "Several tools for a role": a person combines tools, so a role holds one or more; and the subjects that a slice does not call
// for (planning, the repository, the cloud, what is in service) have a role of their own, that nobody is asked about.

const file = (p) => parse(readFileSync(join(p.dir, '.sddpp/tools.yaml'), 'utf8')).tools;
const entry = (p, role) => file(p).find((e) => e.role === role);
const names = (p, role) => toolsIn(entry(p, role)).map((t) => t.name);

test('a role takes another tool, loses one, and keeps what each one was chosen with', (t) => {
  const p = project(t);
  p.ok('decide-tool', 'security-review', '--adopt', 'semgrep', '--kind', 'plugin', '--source', 'someone/semgrep', '--by', 'Owner');
  assert.deepEqual(entry(p, 'security-review').tool, { name: 'semgrep', kind: 'plugin', source: 'someone/semgrep' }, 'one is written as it always was');
  p.ok('decide-tool', 'security-review', '--adopt', 'security-review', '--kind', 'skill', '--add', '--by', 'Owner');
  assert.deepEqual(names(p, 'security-review'), ['semgrep', 'security-review']);
  assert.equal(entry(p, 'security-review').tool, undefined);
  assert.equal(entry(p, 'security-review').tools[0].source, 'someone/semgrep');
  assert.equal(entry(p, 'security-review').history.length, 1);
  assert.match(p.ok('tools'), /semgrep \(plugin\).*security-review \(skill\)/);
  assert.equal(p.run('validate').status, 0);
  p.ok('decide-tool', 'security-review', '--remove', 'semgrep', '--by', 'Owner');
  assert.deepEqual(entry(p, 'security-review').tool, { name: 'security-review', kind: 'skill' });
  const last = p.run('decide-tool', 'security-review', '--remove', 'security-review', '--by', 'Owner');
  assert.equal(last.status, 1);
  assert.match(last.stderr, /--not-needed/);
  assert.equal(p.run('decide-tool', 'security-review', '--remove', 'nothing', '--by', 'Owner').status, 1);
  // without --add it is the answer for the role, as before
  p.ok('decide-tool', 'security-review', '--adopt', 'other', '--kind', 'skill', '--by', 'Owner');
  assert.deepEqual(names(p, 'security-review'), ['other']);
});

test('several tools for a role go in one confirmation, and the same one twice is refused', (t) => {
  const p = project(t);
  p.ok('decide-tool', '--use', 'ui-design=skill:frontend-design,ui-design=skill:emil,lean-code=plugin:ponytail', '--by', 'Owner');
  assert.deepEqual([names(p, 'ui-design'), names(p, 'lean-code')], [['frontend-design', 'emil'], ['ponytail']]);
  assert.equal(p.run('decide-tool', '--use', 'ui-design=skill:emil,ui-design=skill:emil', '--by', 'Owner').status, 1);
});

test('K01: a role with the same tool twice, and one that has both forms', (t) => {
  const p = project(t);
  const at = join(p.dir, '.sddpp/tools.yaml');
  const put = (e) => {
    writeFileSync(at, stringify({ tools: [{ role: 'lean-code', decision: 'adopt', ...e, decided_by: 'Owner', decided_on: '2027-01-01' }] }));
    return validateModel(loadProject(p.dir)).filter((f) => f.file === '.sddpp/tools.yaml' && f.severity === 'error').map((f) => f.rule);
  };
  const a = { name: 'aa', kind: 'skill' };
  const b = { name: 'bb', kind: 'skill' };
  assert.deepEqual(put({ tools: [a, b] }), []);
  assert.deepEqual(put({ tools: [a, a] }), ['K01']);
  for (const bad of [{ tool: a, tools: [a, b] }, { tools: [] }, { tools: [a] }, {}]) assert.ok(put(bad).length, JSON.stringify(bad));
});

test('the card and the project rules name every one, and the roles outside a slice say when they are used', (t) => {
  const p = project(t);
  p.ok('decide-tool', '--use', 'lean-code=plugin:ponytail,lean-code=skill:simple,monitoring=plugin:sentry,plan-tracker=mcp:linear:read-only', '--by', 'Owner');
  const model = loadProject(p.dir);
  const slice = model.slices[0].data;
  assert.match(toolsFor(model, slice).find((x) => x.id === 'lean-code').text, /use ponytail \(plugin\) and simple \(skill\)/);
  assert.ok(!toolsFor(model, slice).some((x) => x.id === 'monitoring'), 'no slice calls for it');
  const line = toolsLine(model.tools.data.tools);
  assert.match(line, /lean-code ponytail, simple;/);
  assert.match(line, /monitoring sentry \(while looking at errors in service\)/);
  assert.match(line, /linear \(mcp, read-only\)/);
});

test('nobody is asked about the new roles: no question, no warning, nothing in a card', (t) => {
  const p = project(t);
  p.ok('decide-tool', '--roles', ROLES.filter((r) => r.asked !== false).map((r) => r.id).join(','), '--not-needed', '--reason', 'We need none of them', '--by', 'Owner');
  const model = loadProject(p.dir);
  assert.deepEqual(undecidedRoles(model), []);
  assert.ok(!validateModel(model).some((f) => f.rule === 'K03'));
  for (const { data } of model.slices) for (const x of toolsFor(model, data)) assert.match(x.text, /not needed/, x.id);
  assert.deepEqual(ROLES.filter((r) => r.asked !== false).map((r) => r.id), ['ui-design', 'ui-capture', 'security-review', 'db-inspect', 'lean-code']);
  for (const r of ROLES) assert.ok(r.when || rolesFor({ kinds: new Set(['frontend', 'backend', 'database', 'infra', 'library']), screens: ['UI-1'], standards: [{ id: 'security', decision: 'adopt' }] }).includes(r), `${r.id} says when it is used`);
});

test('the account of a slice has each tool apart; W11 asks for a reason only when none of an asked role was used', (t) => {
  const p = project(t);
  p.ok('decide-tool', '--use', 'lean-code=skill:aa,lean-code=skill:bb,test-help=skill:cc', '--by', 'Owner');
  const model = loadProject(p.dir);
  const slice = model.slices.find((s) => s.data.components?.length).data;
  const account = toolsAccount(model, slice, [{ slice: slice.id, kind: 'skill', name: 'bb' }]);
  assert.deepEqual(account.filter((a) => a.role === 'lean-code').map((a) => [a.tool, a.used]), [['aa', false], ['bb', true]]);
  const w11 = (tools) => {
    Object.assign(slice, { status: 'done', closed_on: '2099-01-01', audit: { commits: [{ sha: 'abcdef1', kind: 'build' }], tests_added: 1, production_lines: 1, test_lines: 1, mutation_score: null, decisions: [], debt_created: [], deviations: [], tools }, red_approved_by: 'Owner' });
    const found = validateModel(model);
    assert.ok(!found.some((f) => f.rule === 'SCHEMA'), found.filter((f) => f.rule === 'SCHEMA').map((f) => f.message).join('; '));
    return found.filter((f) => f.rule === 'W11').map((f) => f.message).join('\n');
  };
  assert.equal(w11(account), '', 'one of them was used, and nobody is asked about test-help');
  assert.match(w11(account.map((a) => ({ ...a, used: false }))), /aa and bb/);
  assert.match(w11([]), /no account/);
});

test('a program of the terminal is a tool: found by its name, and never said to be unused', (t) => {
  const p = project(t);
  const bin = join(p.dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\n');
  chmodSync(join(bin, 'gh'), 0o755);
  writeFileSync(join(bin, 'aws'), 'not a program');
  const inventory = readInventory({ home: '', root: p.dir, env: { PATH: bin } });
  assert.deepEqual(inventory.cli.map((c) => c.name), ['gh']);
  assert.deepEqual(['gh', 'no-such-program-here', '../gh'].map((n) => hasTool(inventory, 'cli', n)), [true, false, false]);
  p.ok('decide-tool', '--use', 'git-host=cli:gh,lean-code=cli:gh', '--by', 'Owner');
  const model = loadProject(p.dir);
  const slice = model.slices.find((s) => s.data.components?.length).data;
  assert.deepEqual(toolsAccount(model, slice, [{ slice: slice.id, kind: 'skill', name: 'x' }]).map((a) => a.used), [null]);
  assert.match(toolsLine(model.tools.data.tools), /git-host gh \(cli\)/);
});

test('the question for a role that has a tool offers the new one beside it, or in its place', (t) => {
  const p = project(t);
  p.ok('decide-tool', 'lean-code', '--adopt', 'aa', '--kind', 'skill', '--by', 'Owner');
  const options = JSON.parse(p.ok('ask', 'lean-code', '--tool', 'bb', '--kind', 'skill')).questions[0].options.map((o) => o.label);
  assert.ok(options.some((o) => /too/.test(o) && /--adopt bb .*--add/.test(o)), options.join('\n'));
  assert.ok(options.some((o) => /instead/i.test(o) && !/--add/.test(o)), options.join('\n'));
});
