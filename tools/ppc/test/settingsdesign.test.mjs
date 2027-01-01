import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { project } from './settingsproject.mjs';

// docs/settings-plan.md: what the panel saves that is part of the design, the other answers of a standard, and the list of tools.

// ── the design ───────────────────────────────────────────────────
const planOf = (p) => parse(readFileSync(join(p.dir, '.architect/blueprint.yaml'), 'utf8'));
const requestOf = (p, id) => readFileSync(join(p.dir, '.sddpp/change-requests', readdirSync(join(p.dir, '.sddpp/change-requests')).find((f) => f.startsWith(id))), 'utf8');

test('settings: what belongs to the design is saved as one change request that the person accepted, in a commit of its own', (t) => {
  const p = project(t);
  const before = planOf(p);
  const seen = p.preview({ set: { cycle: before.default_mode === 'light' ? 'strict' : 'light', 'size-limit': '320', 'tests-required': 'required', 'mutation-score': '0.8' } });
  assert.deepEqual(seen.design.changes, ['size-limit', 'cycle', 'tests-required', 'mutation-score']);
  assert.ok(seen.design.planned.length && seen.design.planned.every((s) => s.id && s.title));
  const saved = p.save({ set: { cycle: 'light', 'size-limit': '320', 'tests-required': 'required', 'mutation-score': '0.8' } });
  const now = planOf(p);
  assert.deepEqual([now.default_mode, now.test_policy, now.budgets.max_slice_production_lines, now.budgets.min_mutation_score, now.revision], ['light', 'required', 320, 0.8, before.revision + 1]);
  const request = requestOf(p, saved.design.request);
  for (const line of [/^status: applied$/m, /^decided_by: Owner$/m, /^raised_by: design$/m, /Size limit of a slice: .* lines -> 320 lines/]) assert.match(request, line);
  assert.match(p.git('log', '-1', '--format=%s'), new RegExp(`^docs\\(design\\): ${saved.design.request}, `));
  assert.equal(p.git('status', '--porcelain'), '', 'nothing is left to commit');
  assert.equal(p.run('validate').status, 0);
  assert.equal(p.run('check-git').status, 0);
  assert.deepEqual(['cycle', 'size-limit', 'tests-required', 'mutation-score'].map((id) => p.row(id).label), ['Light testing', '320 lines', 'Yes', '80%']);
  p.save({ set: { 'mutation-score': 'none' } });
  assert.equal(planOf(p).budgets.min_mutation_score, undefined);
  assert.equal(p.run('check-git').status, 0);
});

test('settings: a design value that is not one is refused, and nothing is written', (t) => {
  const p = project(t);
  const before = p.state();
  for (const bad of [{ 'size-limit': '19' }, { 'size-limit': '2001' }, { 'size-limit': '20.5' }, { 'size-limit': 'many' }, { cycle: 'fast' }, { 'mutation-score': '1.5' }, { 'tests-required': 'yes' }]) {
    assert.equal(p.apply({ set: bad }).status, 1, JSON.stringify(bad));
    assert.equal(p.state(), before);
  }
});

test('settings: saying that the planned slices still fit is recorded for those slices, and only for them', (t) => {
  const p = project(t);
  const { planned } = p.preview({ set: { 'size-limit': '320' } }).design;
  p.save({ set: { 'size-limit': '320' }, reread: [planned[0].id] });
  const text = (id) => readFileSync(join(p.dir, '.sddpp/slices', readdirSync(join(p.dir, '.sddpp/slices')).find((f) => f.startsWith(id))), 'utf8');
  assert.match(text(planned[0].id), /^reread_by: Owner$/m);
  assert.doesNotMatch(text(planned[1].id), /^reread_by/m);
  // one that was behind an earlier design is not signed by a change that says nothing about it
  assert.ok(!p.preview({ set: { 'size-limit': '330' } }).design.planned.some((s) => s.id === planned[1].id));
  assert.equal(p.apply({ set: { 'size-limit': '330' }, reread: [planned[1].id] }).status, 1);
  assert.equal(p.apply({ set: { security: 'strict' }, reread: [planned[0].id] }).status, 1, 'it goes with a change to the design');
});

test('settings: with files of the design already changed, the commit is left to the person', (t) => {
  const p = project(t);
  writeFileSync(join(p.dir, 'CLAUDE.md'), `${existsSync(join(p.dir, 'CLAUDE.md')) ? readFileSync(join(p.dir, 'CLAUDE.md'), 'utf8') : ''}\nMine.\n`);
  assert.equal(p.preview({ set: { 'size-limit': '320' } }).design.commits, false);
  const head = p.git('rev-parse', 'HEAD');
  const saved = p.save({ set: { 'size-limit': '320' } });
  assert.equal(p.git('rev-parse', 'HEAD'), head);
  assert.match(saved.left.join('\n'), /Commit the change to the design/);
});

test('settings: while a slice is built, what belongs to the design waits for it', (t) => {
  const p = project(t);
  p.ok('start', 'SL-001');
  assert.match(p.row('size-limit').locked, /SL-001/);
  const r = p.apply({ set: { 'size-limit': '320' } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SL-001/);
  p.save({ set: { security: 'strict' } });
});

// ── answers of a standard ────────────────────────────────────────
test('settings: a standard can wait for something, or follow a rule of the person', (t) => {
  const p = project(t);
  const git = p.row('git');
  assert.ok(git.later.some((o) => o.value === 'git_remote'));
  assert.ok(['later', 'custom'].every((v) => git.options.some((o) => o.value === v)));
  p.save({ set: { git: 'later:git_remote', security: 'custom:Follow the rules of our security team' } });
  const now = p.standards();
  assert.deepEqual([now.git.decision, now.git.trigger], ['later', 'git_remote']);
  assert.deepEqual([now.security.choice, now.security.details], ['custom', 'Follow the rules of our security team']);
  assert.deepEqual([p.row('git').value, p.row('security').value, p.row('security').label], ['later:git_remote', 'custom:Follow the rules of our security team', 'Your own rule']);
  const before = p.state();
  for (const bad of [{ git: 'later' }, { git: 'later:high_risk_slice' }, { security: 'custom' }, { security: 'custom:abc' }, { security: 'custom:one\ntwo words' }, { mutation: 'custom:my own rule' }]) {
    assert.equal(p.apply({ set: bad }).status, 1, JSON.stringify(bad));
    assert.equal(p.state(), before);
  }
  p.save({ set: { mutation: 'later' } });
  assert.equal(p.standards().mutation.trigger, 'high_risk_slice');
});

test('settings: what already happened is not offered as something to wait for', (t) => {
  const p = project(t, { remote: true });
  assert.ok(!(p.row('git').later ?? []).some((o) => o.value === 'git_remote'));
});

// ── tools ────────────────────────────────────────────────────────
test('settings: a tool says what it is and what it does, and the one pp-suite knows is there without being installed', (t) => {
  const p = project(t);
  const skill = join(p.dir, '.claude/skills/neat');
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), '---\nname: neat\ndescription: "Writes less code. Use it always."\n---\nbody');
  mkdirSync(join(p.dir, '.claude/skills/loose'));
  writeFileSync(join(p.dir, '.claude/skills/loose/SKILL.md'), '---\nname: loose\ndescription: Use it: a colon and no quotes\n---\n');
  writeFileSync(join(p.dir, '.mcp.json'), JSON.stringify({ mcpServers: { db: { command: 'secret-command', env: { TOKEN: 'secret-token' } } } }));
  const printed = p.ok('settings', '--json');
  const row = JSON.parse(printed).settings.find((s) => s.id === 'tool:lean-code');
  const at = (value) => row.options.find((o) => o.value === value);
  assert.deepEqual([at('skill:neat').label, at('skill:neat').type, at('skill:neat').text], ['neat', 'Skill', 'Writes less code. Use it always.']);
  assert.equal(at('skill:loose').text, 'Use it: a colon and no quotes');
  assert.ok(!at('undecided'), 'not having chosen is not a tool');
  assert.equal(at('mcp:db:read-only').type, 'MCP, read only');
  assert.equal(at('skill:security-review').type, 'Built in');
  assert.doesNotMatch(printed, /secret-/);
  assert.deepEqual([row.known.name, row.known.install.length > 0], ['ponytail', true]);
});
