import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { CLI, repo } from './helpers.mjs';
import { PROFILES, PROFILE_STANDARDS, valuesOf } from '../src/profiles.mjs';
import { recommend, STANDARDS, validChoice } from '../src/standards.mjs';

// docs/settings-plan.md: one place to read every setting, and one command that saves several, all or nothing.

/** The example in a git repository, with no decided standards unless `keep`, and the commands to use it. */
function project(t, { remote = false, keep = false } = {}) {
  const p = repo(t);
  if (!keep) for (const f of ['standards', 'parallel', 'tools', 'autonomy']) rmSync(join(p.dir, `.sddpp/${f}.yaml`), { force: true });
  if (remote) p.git('remote', 'add', 'origin', 'https://github.com/someone/something.git');
  p.git('add', '-A');
  p.git('commit', '-q', '--allow-empty', '-m', 'nothing decided');
  p.run = (...args) => spawnSync('node', [CLI, ...args], { cwd: p.dir, encoding: 'utf8', env: { ...process.env, HOME: p.dir } });
  p.ok = (...args) => {
    const r = p.run(...args);
    assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  p.read = () => JSON.parse(p.ok('settings', '--json'));
  p.row = (id) => p.read().settings.find((s) => s.id === id);
  p.preview = (changes) => JSON.parse(p.ok('settings', '--preview', JSON.stringify(changes), '--json'));
  p.apply = (changes, seen = p.read().seen) => p.run('settings', '--apply', JSON.stringify(changes), '--seen', seen, '--by', 'Owner', '--json');
  p.save = (changes) => {
    const r = p.apply(changes);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  p.standards = () => Object.fromEntries((parse(readFileSync(join(p.dir, '.sddpp/standards.yaml'), 'utf8')).standards ?? []).map((s) => [s.id, s]));
  p.state = () => p.git('status', '--porcelain', '-uall') + p.git('diff');
  return p;
}

// ── the profiles ─────────────────────────────────────────────────
const shop = { components: [{ kind: 'frontend' }, { kind: 'backend' }, { kind: 'database' }] };
const shared = { gitRemote: 'https://github.com/a/b.git' };

test('profiles: Basic is what pp-suite recommends, so there is one source of defaults', () => {
  for (const [bp, facts] of [[shop, shared], [shop, {}], [{ components: [{ kind: 'library' }] }, {}]]) {
    const recommended = recommend(bp, facts);
    for (const id of PROFILE_STANDARDS) {
      const { why, ...plain } = recommended[id];
      assert.deepEqual(valuesOf('basic', recommended)[id], plain);
    }
  }
});

test('profiles: Light and Strict are the table of the plan', () => {
  const choices = (name) => Object.fromEntries(Object.entries(valuesOf(name, recommend(shop, shared))).map(([id, a]) => [id, a.choice]));
  assert.deepEqual(choices('light'), { 'code-review': 'none', experience: 'glance', security: 'basic', observability: 'errors', git: 'trunk' });
  assert.deepEqual(choices('strict'), { 'code-review': 'full', experience: 'review', security: 'strict', observability: 'logs-metrics', git: 'branch-per-slice-pr' });
  for (const name of Object.keys(PROFILES)) for (const [id, choice] of Object.entries(choices(name))) assert.ok(validChoice(id, choice), `${name}: ${id} ${choice}`);
});

test('profiles: what the project does not need stays out, and without a remote there is no pull request', () => {
  const alone = valuesOf('strict', recommend({ components: [{ kind: 'infra' }] }, {}));
  assert.equal(alone.security.decision, 'not_needed');
  assert.equal(alone.experience.decision, 'not_needed');
  assert.equal(alone['code-review'].choice, 'none', 'there is no code to review');
  assert.equal(alone.git.choice, 'trunk');
});

test('profiles: none of them touches CI, production or mutation testing', () => {
  for (const name of Object.keys(PROFILES)) assert.deepEqual(Object.keys(valuesOf(name, recommend(shop, shared))).sort(), [...PROFILE_STANDARDS].sort());
  for (const id of ['ci', 'production', 'mutation']) assert.ok(!PROFILE_STANDARDS.includes(id));
});

// ── reading ──────────────────────────────────────────────────────
test('settings: reading writes nothing, and a project with nothing decided has no profile', (t) => {
  const p = project(t);
  const before = p.state();
  const s = p.read();
  assert.equal(p.state(), before);
  assert.equal(s.profile, null);
  assert.equal(s.readOnly, undefined);
  for (const section of ['work', 'tests', 'quality', 'git', 'tools']) assert.ok(s.settings.some((x) => x.section === section), section);
  const security = s.settings.find((x) => x.id === 'security');
  assert.equal(security.value, 'undecided');
  assert.ok(security.options.every((o) => o.label && o.text));
  assert.match(p.ok('settings'), /Security\s+Not decided/);
});

test('settings: each value is the one its own command wrote', (t) => {
  const p = project(t);
  p.ok('decide-standard', 'security', '--adopt', 'strict', '--by', 'Owner');
  p.ok('decide-standard', 'git', '--adopt', 'branch-per-slice', '--by', 'Owner');
  p.ok('decide-standard', 'ci', '--adopt', 'local', '--by', 'Owner');
  p.ok('decide-standard', 'mutation', '--adopt', 'close', '--by', 'Owner');
  p.ok('pace', 'automatic', '--test', 'npm run all', '--chats', '3', '--cost', '12', '--install', 'npm ci', '--by', 'Owner');
  p.ok('delegate', '--offer', 'on', '--by', 'Owner');
  p.ok('delegate', '--small-debt', 'off');
  p.ok('map', '--on', '--descriptions', 'clone');
  p.ok('decide-tool', 'lean-code', '--adopt', 'ponytail', '--kind', 'plugin', '--by', 'Owner');
  const now = Object.fromEntries(p.read().settings.map((x) => [x.id, x.value]));
  for (const [id, value] of Object.entries({ security: 'strict', git: 'branch-per-slice', ci: 'local', mutation: 'close', parallel: 'on', opens: 'pp-suite', test: 'npm run all', chats: '3', cost: '12', install: 'npm ci', offer: 'on', 'small-debt': 'off', map: 'on', 'tool:lean-code': 'plugin:ponytail' })) assert.equal(now[id], value, id);
  p.ok('pace', 'assisted', '--by', 'Owner');
  assert.equal(p.row('opens').value, 'you');
  p.ok('pace', 'manual', '--by', 'Owner');
  assert.equal(p.row('parallel').value, 'off');
});

test('settings: what belongs to the design is shown with the request that changes it, and cannot be saved', (t) => {
  const p = project(t);
  for (const id of ['cycle', 'size-limit', 'tests-required', 'mutation-score']) {
    const row = p.row(id);
    assert.equal(row.kind, 'design', id);
    assert.match(row.chat, /^\/pp-change /);
    const r = p.apply({ set: { [id]: 'x' } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /part of the design/);
  }
});

test('settings: a standard that waited for something that happened needs the person', (t) => {
  const p = project(t);
  p.ok('decide-standard', 'ci', '--later', '--trigger', 'git_remote', '--by', 'Owner');
  assert.ok(!p.read().needs.some((n) => n.id === 'ci'));
  p.git('remote', 'add', 'origin', 'https://github.com/someone/something.git');
  const now = p.read();
  assert.ok(now.needs.some((n) => n.id === 'ci'));
  assert.equal(now.settings.find((x) => x.id === 'ci').suggested.value, 'github');
});

// ── a profile ────────────────────────────────────────────────────
test('settings: a profile fills what nobody chose, and keeps what the person did', (t) => {
  const p = project(t, { remote: true });
  p.ok('decide-standard', 'experience', '--adopt', 'glance', '--by', 'Owner');
  const before = p.state();
  const seen = p.preview({ profile: 'strict' });
  assert.equal(p.state(), before, 'a preview writes nothing');
  assert.deepEqual(seen.kept.map((k) => k.id), ['experience']);
  assert.equal(seen.kept[0].profileValue, 'review');
  const saved = p.save({ profile: 'strict' });
  const now = p.standards();
  assert.equal(now.experience.choice, 'glance');
  assert.equal(now.experience.from_profile, undefined);
  for (const id of ['security', 'observability', 'git', 'code-review']) assert.equal(now[id].from_profile, 'strict', id);
  assert.equal(now.ci, undefined, 'a profile says nothing about CI');
  assert.equal(p.read().profile, 'strict');
  assert.deepEqual(p.read().own, ['experience']);
  assert.deepEqual(saved.changes.map((c) => c.id).sort(), seen.changes.map((c) => c.id).sort(), 'the preview says what is saved');
});

test('settings: from one profile to another, what the first put is replaced and the history says so', (t) => {
  const p = project(t, { remote: true });
  p.save({ profile: 'strict' });
  p.save({ profile: 'light' });
  const now = p.standards();
  assert.deepEqual([now.security.choice, now.git.choice, now['code-review'].choice], ['basic', 'trunk', 'none']);
  assert.equal(now.security.history.at(-1).choice, 'strict');
  assert.equal(now.security.history.at(-1).from_profile, 'strict');
  assert.equal(p.read().profile, 'light');
});

test('settings: a value the new profile has too changes only its origin, with no new history', (t) => {
  const p = project(t, { remote: true });
  p.save({ profile: 'light' });
  const day = p.standards().security;
  p.save({ profile: 'basic' });
  const now = p.standards().security;
  assert.equal(now.from_profile, 'basic');
  assert.equal(now.history, undefined);
  assert.equal(now.decided_on, day.decided_on);
});

test('settings: `use` gives one value back to the profile, and `all` every one', (t) => {
  const p = project(t, { remote: true });
  for (const [id, choice] of [['experience', 'glance'], ['security', 'basic']]) p.ok('decide-standard', id, '--adopt', choice, '--by', 'Owner');
  p.save({ profile: 'strict', use: ['experience'] });
  assert.equal(p.standards().experience.choice, 'review');
  assert.equal(p.standards().security.choice, 'basic');
  p.save({ profile: 'strict', all: true });
  assert.equal(p.standards().security.choice, 'strict');
  assert.deepEqual(p.read().own, []);
});

test('settings: a value chosen beside the profile is the person\'s', (t) => {
  const p = project(t, { remote: true });
  p.save({ profile: 'strict', set: { security: 'basic' } });
  const now = p.standards();
  assert.equal(now.security.choice, 'basic');
  assert.equal(now.security.from_profile, undefined);
  assert.equal(now['code-review'].from_profile, 'strict');
});

test('settings: a measuring command recorded on a profile\'s value does not make it the person\'s', (t) => {
  const p = project(t, { remote: true });
  p.save({ profile: 'strict' });
  p.ok('decide-standard', 'experience', '--measure', 'npm run measure', '--by', 'Owner');
  assert.equal(p.standards().experience.from_profile, 'strict');
  p.save({ profile: 'light' });
  assert.equal(p.standards().experience.choice, 'glance');
  assert.equal(p.standards().experience.measure_command, 'npm run measure');
});

test('settings: a profile touches no tool, command, limit, pace, map or standard outside its table', (t) => {
  const p = project(t, { remote: true });
  p.ok('pace', 'assisted', '--test', 'npm run all', '--by', 'Owner');
  p.ok('decide-tool', 'lean-code', '--adopt', 'ponytail', '--kind', 'plugin', '--by', 'Owner');
  p.ok('decide-standard', 'ci', '--adopt', 'local', '--by', 'Owner');
  const files = ['parallel', 'tools'].map((f) => readFileSync(join(p.dir, `.sddpp/${f}.yaml`), 'utf8'));
  for (const profile of Object.keys(PROFILES)) p.save({ profile, all: true });
  assert.deepEqual(['parallel', 'tools'].map((f) => readFileSync(join(p.dir, `.sddpp/${f}.yaml`), 'utf8')), files);
  assert.equal(p.standards().ci.choice, 'local');
  assert.equal(p.standards().production, undefined);
  assert.equal(p.standards().mutation, undefined);
  assert.equal(existsSync(join(p.dir, '.sddpp/autonomy.yaml')), false);
});

// ── saving ───────────────────────────────────────────────────────
test('settings: every kind of setting is saved where its own command keeps it', (t) => {
  const p = project(t);
  p.save({ set: { security: 'strict', observability: 'not_needed', ci: 'local', mutation: 'close', test: 'npm run all', parallel: 'on', opens: 'pp-suite', chats: '3', cost: '12', install: 'npm ci', offer: 'on', 'small-debt': 'off', map: 'on', 'tool:ui-design': 'skill:security-review' } });
  const pace = JSON.parse(p.ok('pace', '--json'));
  assert.deepEqual([pace.pace, pace.test, pace.chats, pace.cost, pace.install, pace.decided_by], ['automatic', 'npm run all', 3, 12, 'npm ci', 'Owner']);
  assert.match(p.ok('standards', 'security'), /strict \(Owner/);
  assert.match(p.standards().observability.reason, /settings panel/);
  const autonomy = parse(readFileSync(join(p.dir, '.sddpp/autonomy.yaml'), 'utf8'));
  assert.deepEqual([autonomy.offer, autonomy.small_debt], [true, false]);
  assert.equal(JSON.parse(readFileSync(join(p.dir, '.sddpp/map/settings.json'), 'utf8')).html, true);
  assert.equal(parse(readFileSync(join(p.dir, '.sddpp/tools.yaml'), 'utf8')).tools.find((x) => x.role === 'ui-design').tool.name, 'security-review');
  assert.equal(p.run('validate').status, 0);
  p.save({ set: { mutation: 'no', parallel: 'off', 'tool:ui-design': 'none', offer: 'off', map: 'off' } });
  const now = Object.fromEntries(p.read().settings.map((x) => [x.id, x.value]));
  assert.deepEqual([now.mutation, now.parallel, now['tool:ui-design'], now.offer, now.map], ['no', 'off', 'none', 'off', 'off']);
  assert.equal(now.test, 'npm run all');
});

test('settings: one refused value leaves nothing written', (t) => {
  const p = project(t);
  const before = p.state();
  // an empty text is not a value (the trial of 2026-12-31: a field the person emptied arrives as '')
  for (const bad of [{ test: '' }, { test: 'echo "$HOME"' }, { security: 'paranoid' }, { cost: '-1' }, { chats: '9' }, { 'tool:nothing': 'none' }, { nothing: 'x' }]) {
    const r = p.apply({ profile: 'strict', set: { offer: 'on', 'map': 'on', ...bad } });
    assert.equal(r.status, 1, JSON.stringify(bad));
    assert.ok(r.stderr.trim());
    assert.equal(p.state(), before, JSON.stringify(bad));
  }
});

test('settings: a mark that is missing or old is refused, and nothing is written', (t) => {
  const p = project(t);
  const old = p.read().seen;
  p.ok('decide-standard', 'security', '--adopt', 'basic', '--by', 'Owner');
  const before = p.state();
  const r = p.apply({ set: { security: 'strict' } }, old);
  assert.equal(r.status, 3, 'a code of its own: the panel reads again and keeps the draft');
  assert.match(r.stderr, /changed since/);
  assert.equal(p.run('settings', '--apply', '{"profile":"light"}', '--by', 'Owner').status, 1);
  assert.equal(p.state(), before);
});

test('settings: text that is not changes, or changes nothing, is refused', (t) => {
  const p = project(t);
  for (const text of ['nonsense', '[]', '{"profile":"extreme"}', '{"surprise":1}', '{"set":[]}', '{}', '{"use":["security"]}']) {
    const r = p.run('settings', '--apply', text, '--seen', p.read().seen, '--by', 'Owner');
    assert.equal(r.status, 1, text);
    assert.doesNotMatch(r.stderr, /at .*\.mjs/, 'a message, not a stack');
  }
});

test('settings: saving writes the project rules again and says what is left', (t) => {
  const p = project(t, { remote: true });
  const saved = p.save({ profile: 'strict', set: { ci: 'github' } });
  assert.match(readFileSync(join(p.dir, 'CLAUDE.md'), 'utf8'), /security strict/);
  assert.ok(saved.left.some((x) => /ppc init --apply --update/.test(x)), 'the CI workflow is not written by this command');
  assert.notEqual(saved.seen, undefined);
  assert.equal(saved.seen, p.read().seen);
});

test('settings: the preview warns of a check that would start to complain', (t) => {
  const p = project(t);
  const file = join(p.dir, '.architect/blueprint.yaml');
  const text = readFileSync(file, 'utf8');
  const kinds = [...text.matchAll(/attribute: (security|operability|usability)/g)].map((m) => m[1]);
  // whichever standard the example has no quality attribute for is the one that warns
  const without = [['security', 'security', 'strict'], ['observability', 'operability', 'logs-metrics'], ['experience', 'usability', 'review']].find(([, k]) => !kinds.includes(k));
  assert.ok(without, 'the example covers every kind: change this test');
  assert.match(p.preview({ set: { [without[0]]: without[2] } }).warnings.join('\n'), /quality attribute/);
});

test('settings: Strict suggests Strict testing and does not turn it on', (t) => {
  const p = project(t);
  const file = join(p.dir, '.architect/blueprint.yaml');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^default_mode: .*\n/m, '').replace(/^budgets:/m, 'default_mode: light\nbudgets:'));
  const before = readFileSync(file, 'utf8');
  const seen = p.preview({ profile: 'strict' });
  assert.match(seen.suggested.chat, /^\/pp-change /);
  p.save({ profile: 'strict' });
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(p.preview({ profile: 'light' }).suggested, undefined);
});

test('settings: from the folder of a slice it only shows', (t) => {
  const p = project(t);
  const other = `${p.dir}-slice`;
  p.git('worktree', 'add', '-q', '-b', 'slice/SL-004', other);
  t.after(() => rmSync(other, { recursive: true, force: true }));
  const run = (...args) => spawnSync('node', [CLI, ...args], { cwd: other, encoding: 'utf8' });
  const now = JSON.parse(run('settings', '--json').stdout);
  assert.equal(now.readOnly, p.dir);
  const r = run('settings', '--apply', '{"profile":"light"}', '--seen', now.seen, '--by', 'Owner');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /main folder/);
});

test('settings: without a design it says so', (t) => {
  const p = project(t);
  rmSync(join(p.dir, '.architect/blueprint.yaml'));
  const r = p.run('settings', '--json');
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).noDesign, true);
  assert.match(p.ok('settings'), /no design yet/);
});

test('settings: every choice of every standard has its words', () => {
  // a choice added to standards.mjs without its label would show as an identifier in the panel
  return import('../src/settings.mjs').then(({ CHOICE_WORDS }) => {
    for (const s of STANDARDS) for (const choice of Object.keys(s.choices)) assert.ok(CHOICE_WORDS[s.id]?.[choice]?.label && CHOICE_WORDS[s.id][choice].text, `${s.id} ${choice}`);
  });
});
