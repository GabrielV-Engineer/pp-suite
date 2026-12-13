import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProject } from '../src/load.mjs';
import { constitutionState, writeConstitution, CONSTITUTION_FILE } from '../src/constitution.mjs';
import { nextSteps, nextJson } from '../src/next.mjs';
import { sessionContext } from '../src/session.mjs';
import { CLI, EXAMPLE, repo } from './helpers.mjs';

// The block in CLAUDE.md is what every session loads, and it is generated from the design, the standards, the tools and pp-suite's own
// text. Whether it is behind is found by generating it again and comparing: no dates, no stored hashes, no model. `ppc next` then puts
// `ppc constitution` first, as a step the agent runs (decided 2026-12-13).

function copy(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ppc-constitution-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(EXAMPLE, dir, { recursive: true });
  return dir;
}
const written = (t) => {
  const dir = copy(t);
  writeConstitution(dir);
  return dir;
};
const state = (dir, change = () => {}) => {
  const model = loadProject(dir);
  change(model);
  return constitutionState(dir, model);
};
const claude = (dir) => join(dir, CONSTITUTION_FILE);

test('constitutionState: current right after ppc constitution, and what a person wrote outside the markers does not count', (t) => {
  const dir = written(t);
  assert.equal(state(dir), 'current');
  writeFileSync(claude(dir), `# My notes\n\nKeep the API small.\n\n${readFileSync(claude(dir), 'utf8')}\nMore of my own words.\n`);
  assert.equal(state(dir), 'current');
});

test('constitutionState: stale when anything the block is made from changed, or the block was edited by hand', (t) => {
  const dir = written(t);
  assert.equal(state(dir, (m) => { m.standards.data.standards.find((x) => x.id === 'ci').choice = 'github'; }), 'stale', 'a standard decided again');
  assert.equal(state(dir, (m) => { m.blueprint.data.revision += 1; }), 'stale', 'the design moved to a new revision');
  assert.equal(state(dir, (m) => { m.blueprint.data.default_mode = m.blueprint.data.default_mode === 'light' ? 'strict' : 'light'; }), 'stale', 'the default cycle');
  assert.equal(state(dir, (m) => { m.blueprint.data.budgets.max_slice_production_lines += 50; }), 'stale', 'the budget');
  writeFileSync(claude(dir), readFileSync(claude(dir), 'utf8').replace('## Project rules (pp-suite)', '## Project rules (pp-suite, edited)'));
  assert.equal(state(dir), 'stale', 'an edit between the markers');
});

test('constitutionState: missing without CLAUDE.md or without the block, and stale when the end marker is gone', (t) => {
  const dir = copy(t);
  assert.equal(state(dir), 'missing');
  writeFileSync(claude(dir), '# My own rules only\n');
  assert.equal(state(dir), 'missing');
  writeConstitution(dir);
  writeFileSync(claude(dir), readFileSync(claude(dir), 'utf8').replace('<!-- pp-suite:end -->', ''));
  assert.equal(state(dir), 'stale', 'ppc constitution then fails with a message that says how to fix it');
});

test('constitutionState: null when there is no design to generate it from, or the design has errors', (t) => {
  const dir = written(t);
  assert.equal(state(dir, (m) => { m.blueprint = null; }), null);
  assert.equal(state(dir, (m) => { m.blueprint.data.components.find((c) => c.kind === 'frontend').may_depend_on.push('database'); }), null, 'D02: ppc next shows the design errors first');
});

// ── ppc next ─────────────────────────────────────────────────────
const base = () => loadProject(EXAMPLE);

test('nextSteps: a stale or missing block puts ppc constitution first, as a plain command the agent runs', () => {
  for (const constitution of ['stale', 'missing']) {
    const next = nextSteps(base(), [], [], { constitution });
    assert.equal(next.actions[0].command, 'ppc constitution', constitution);
    assert.equal(next.actions[0].who, 'agent');
    assert.equal(nextJson(next).kind, 'run');
    assert.deepEqual(next.actions.slice(1), nextSteps(base(), [], []).actions, 'the rest of the steps stay as they were');
  }
  assert.match(nextSteps(base(), [], [], { constitution: 'stale' }).actions[0].what, /does not match/);
  assert.match(nextSteps(base(), [], [], { constitution: 'missing' }).actions[0].what, /has no/);
});

test('nextSteps: nothing changes when the block is current, unknown or not asked about', () => {
  const plain = nextSteps(base(), [], []).actions;
  for (const constitution of ['current', null, undefined]) assert.deepEqual(nextSteps(base(), [], [], { constitution }).actions, plain, String(constitution));
});

test('nextSteps: it goes first even when a decision of the person is waiting, since it takes no time and the rest reads those rules', () => {
  const waiting = () => {
    const m = base();
    const s = m.slices.find((x) => x.data.id === 'SL-001').data;
    s.status = 'planned';
    delete s.approved_by;
    return m;
  };
  const plain = nextSteps(waiting(), [], []);
  assert.ok(plain.actions[0].decision, 'SL-001 waits for its approval');
  const next = nextSteps(waiting(), [], [], { constitution: 'stale' });
  assert.equal(next.actions[0].command, 'ppc constitution');
  assert.deepEqual(next.actions[1], plain.actions[0]);
});

// ── end to end ───────────────────────────────────────────────────
const ppc = (args, dir) => spawnSync(process.execPath, [CLI, ...args, dir], { encoding: 'utf8' });

test('ppc next and the session start: nothing while the block is current; first, once a standard was decided and it was not rewritten', (t) => {
  const r = repo(t);
  assert.doesNotMatch(ppc(['next'], r.dir).stdout, /ppc constitution/);
  assert.doesNotMatch(sessionContext(r.dir), /ppc constitution/);
  const standards = join(r.dir, '.sddpp/standards.yaml');
  r.commit('chore: CI moves to GitHub', { '.sddpp/standards.yaml': readFileSync(standards, 'utf8').replace('choice: local', 'choice: github') });
  const json = JSON.parse(ppc(['next', '--json'], r.dir).stdout);
  assert.equal(json.kind, 'run');
  assert.equal(json.command, 'ppc constitution');
  assert.match(sessionContext(r.dir), /ppc constitution/);
  assert.equal(ppc(['constitution'], r.dir).status, 0);
  assert.doesNotMatch(ppc(['next'], r.dir).stdout, /ppc constitution/);
});
