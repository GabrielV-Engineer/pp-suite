import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { changedFiles } from '../src/changed.mjs';
import { redCommitFiles } from '../src/decisions.mjs';
import { lastClosedSlice } from '../src/floorplan.mjs';
import { checkGit, dirtyDesign, dirtyPaths } from '../src/gitcheck.mjs';
import { allPaths, measure } from '../src/gitmeasure.mjs';
import { ciWarning, plan as installPlan } from '../src/install.mjs';
import { approveRed, approveSlice, finish, reread, start } from '../src/lifecycle.mjs';
import { loadProject } from '../src/load.mjs';
import { maturityReport, maturityWorksheet } from '../src/maturity.mjs';
import { sliceProductionFiles } from '../src/mutation.mjs';
import { closedInOrder, releaseFacts } from '../src/release.mjs';
import { sealPath } from '../src/seal.mjs';
import { buildFacts } from '../src/session.mjs';
import { shortcutsOf } from '../src/shortcuts.mjs';
import { projectFacts } from '../src/standards.mjs';
import { validateModel } from '../src/validate.mjs';
import { CLI, lines, repo } from './helpers.mjs';
import { close, code, errors, git, head, ppc, project } from './joinproject.mjs';

// The project may be a folder of its repository. git names files from the top (`web/src/x.ts`) and the project from its own folder
// (`src/x.ts`): ppc compared one with the other, so its own records counted as code and several rules never fired. The folder has a space and
// an accent, which git quotes when it is not asked for `-z`.

const INSIDE = 'apps/mi añadido';
const BP = '.architect/blueprint.yaml';
const S1 = '.sddpp/slices/SL-001-deployable-skeleton.md';
const S2 = '.sddpp/slices/SL-002-create-and-list-tasks.md';
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8');
const inside = (t) => repo(t, { inside: INSIDE });
const audit = (commits) => ({ commits, tests_added: 1, decisions: [], debt_created: [], deviations: [] });
const found = (dir, rule) => checkGit(loadProject(dir), dir).filter((f) => f.rule === rule);
const PKG = (command) => `${JSON.stringify({ scripts: { test: command } })}\n`;

/** SL-001, strict, with its red and green commits; `green` are the files of the second one. */
function strict(t, { red = {}, green = {}, after } = {}) {
  const r = inside(t);
  start(r.dir, 'SL-001');
  const first = r.commit('red(SL-001): tests', { 'tests/one.test.ts': lines(3), ...red });
  approveRed(r.dir, 'reviewer');
  const commits = [{ sha: first, kind: 'red' }, { sha: r.commit('green(SL-001): code', { 'src/one.ts': lines(5), ...green }), kind: 'green' }];
  after?.(r, commits);
  return { r, commits };
}

test('a strict slice closes with the figures of its own files, and git agrees with its audit', (t) => {
  const { r, commits } = strict(t);
  finish(r.dir, 'SL-001', audit(commits));
  const model = loadProject(r.dir);
  const s = model.slices.find((x) => x.data.id === 'SL-001').data;
  assert.deepEqual([s.audit.production_lines, s.audit.test_lines], [5, 3]);
  assert.deepEqual([...validateModel(model), ...checkGit(model, r.dir)].filter((f) => f.severity === 'error'), []);
});

test('uncommitted changes: the records of ppc are not code, and a change outside the project is named from it', (t) => {
  const r = inside(t);
  r.write({ '.sddpp/note.md': 'x\n', '.architect/note.md': 'x\n', 'src/a.ts': 'x\n', '../other/b.ts': 'x\n' });
  assert.deepEqual(dirtyPaths(r.dir).sort(), ['../other/b.ts', 'src/a.ts']);
  assert.deepEqual(dirtyDesign(r.dir), ['.architect/note.md']);
});

test('what a commit of a slice changes outside the project is counted, named and warned about, and never given to Stryker', (t) => {
  const { r, commits } = strict(t, { green: { '../other/b.ts': lines(7) } });
  assert.equal(measure(r.dir, commits[1].sha).production_lines, 12);
  assert.ok(allPaths(r.dir, commits[1].sha).includes('../other/b.ts'));
  assert.deepEqual(sliceProductionFiles(r.dir, commits), ['src/one.ts']);
  finish(r.dir, 'SL-001', audit(commits));
  assert.match(found(r.dir, 'C11')[0]?.message ?? '', /\.\.\/other\/b\.ts/);
});

test('C02 and C06: the approved tests are locked, whether or not the audit lists the commit that changes them', (t) => {
  const listed = strict(t, { green: { 'tests/one.test.ts': 'changed\n' } });
  assert.throws(() => finish(listed.r.dir, 'SL-001', audit(listed.commits)), /C02.*tests\/one\.test\.ts/s);
  const hidden = strict(t, { after: (r) => r.commit('chore: tidy', { 'tests/one.test.ts': 'changed\n' }) });
  assert.throws(() => finish(hidden.r.dir, 'SL-001', audit(hidden.commits)), /C06.*tests\/one\.test\.ts/s);
});

test('C06: a test of another project of the repository is not one of this one', (t) => {
  const { r, commits } = strict(t, { after: (x) => x.commit('feat: the other project', { '../other/tests/b.test.ts': 'theirs\n' }) });
  finish(r.dir, 'SL-001', audit(commits));
  assert.deepEqual(found(r.dir, 'C06'), []);
});

test('C07: the test script of the project is the one compared', (t) => {
  const { r, commits } = strict(t, { red: { 'package.json': PKG('node --test') }, after: (x) => x.commit('chore: script', { 'package.json': PKG('true') }) });
  assert.throws(() => finish(r.dir, 'SL-001', audit(commits)), /C07/);
});

test('C08: the design changed by a commit of the slice, or by one the audit leaves out', (t) => {
  const change = { '.architect/architecture.md': 'another\n' };
  const listed = strict(t, { green: change });
  assert.throws(() => finish(listed.r.dir, 'SL-001', audit(listed.commits)), /C08.*\.architect\/architecture\.md/s);
  const hidden = strict(t, { after: (r) => r.commit('docs: notes', change) });
  assert.throws(() => finish(hidden.r.dir, 'SL-001', audit(hidden.commits)), /C08.*the design changed while the slice was in progress \(\.architect\/architecture\.md,/s);
});

test('C09: a file of a component the slice does not list', (t) => {
  const r = inside(t);
  const sha = r.commit('build(SL-004): the work', { 'src/a.ts': 'x\n', 'migrations/2.sql': 'x\n' });
  const model = loadProject(r.dir);
  for (const c of model.blueprint.data.components) c.paths = { frontend: ['public/**'], backend: ['src/**'], database: ['migrations/**'] }[c.id];
  Object.assign(model.slices.find((x) => x.data.id === 'SL-004').data, { status: 'done', mode: 'light', audit: { ...audit([{ sha, kind: 'build' }]), production_lines: 2, test_lines: 0 } });
  const c09 = checkGit(model, r.dir).filter((f) => f.rule === 'C09');
  assert.match(c09[0]?.message ?? '', /migrations\/2\.sql, which belong to database/);
  assert.doesNotMatch(c09[0].message, /src\/a\.ts/);
});

test('C14: a blueprint changed without raising its revision is found, and one a person decided is not', (t) => {
  const request = '---\nid: CR-0002\ntitle: Room\nstatus: applied\nraised_by: SL-001\nblueprint_revision: 1\ndecided_by: reviewer\naffects:\n  constraints: [CON-001]\n---\n\n## Problem\n\nMore room.\n';
  for (const [revision, files, count] of [[1, {}, 1], [2, {}, 1], [2, { '.sddpp/change-requests/CR-0002-room.md': request }, 0]]) {
    const r = inside(t);
    r.commit('chore(SL-001): record', { [S1]: read(r.dir, S1).replace(/^status: .*$/m, `$&\nstarted_at: ${r.git('rev-parse', 'HEAD')}`) });
    r.commit('docs(design): room', { ...files, [BP]: read(r.dir, BP).replace(/^revision: 1$/m, `revision: ${revision}`).replace(/max_slice_production_lines: \d+/, 'max_slice_production_lines: 1500') });
    assert.equal(found(r.dir, 'C14').length, count, `revision ${revision}, ${Object.keys(files).length} requests`);
  }
});

test('C15: a slice moved by hand to a newer design is found, and one reread is not', (t) => {
  const r = inside(t);
  r.commit('chore: pin ppc', { '.sddpp/ppc-version': `${'a'.repeat(40)}\n` });
  r.commit('docs(design): revision 2', { [BP]: read(r.dir, BP).replace(/^revision: 1$/m, 'revision: 2') });
  r.commit('docs: notes', { [S2]: read(r.dir, S2).replace(/^blueprint_revision: \d+$/m, 'blueprint_revision: 2') });
  assert.deepEqual(found(r.dir, 'C15').map((f) => f.file), [S2]);
  r.commit('docs: back', { [S2]: read(r.dir, S2).replace(/^blueprint_revision: \d+$/m, 'blueprint_revision: 1') });
  reread(r.dir, { ids: ['SL-002'], by: 'reviewer' });
  r.commit('docs(slices): reread', {});
  assert.deepEqual(found(r.dir, 'C15'), []);
});

test('what ppc tells a person names the files of the project, and knows which ones are tests', (t) => {
  const { r, commits } = strict(t, { green: { 'src/two.ts': '// ponytail: a list in memory, one user, a table when there are two\n' } });
  assert.deepEqual(redCommitFiles(r.dir, 'SL-001').filter((f) => !f.startsWith('.sddpp/')), ['tests/one.test.ts']);
  const { files } = changedFiles(r.dir, commits);
  assert.deepEqual(files.map((f) => [f.path, f.kind, f.status, f.added, f.exists]), [['src/one.ts', 'code', 'created', 5, true], ['src/two.ts', 'code', 'created', 1, true], ['tests/one.test.ts', 'test', 'created', 3, true]]);
  finish(r.dir, 'SL-001', audit(commits));
  r.commit('chore(SL-001): close slice', {});
  const model = loadProject(r.dir);
  assert.deepEqual(lastClosedSlice(r.dir, model).files, ['src/one.ts', 'src/two.ts', 'tests/one.test.ts']);
  assert.equal(closedInOrder(r.dir, model).length, 1);
  assert.deepEqual(shortcutsOf(r.dir, model, 'SL-001').map((s) => s.file), ['src/two.ts']);
  const suite = () => {
    model.slices.find((s) => s.data.id === 'SL-001').data.audit.suite = { passed: 3, failed: 0 };
    return JSON.stringify(releaseFacts(r.dir, model));
  };
  r.commit('docs: notes', { '.architect/note.md': 'x\n' });
  assert.match(suite(), /nothing it depends on changed since/);
  r.write({ 'src/one.ts': 'x\n', '../other/b.ts': 'x\n' });
  assert.match(suite(), /1 file it may depend on changed since/);
  r.commit('build(SL-002): with a test', { 'checks/two.ts': 'x\n' });
  r.commit('build(SL-003): without one', { 'src/three.ts': 'x\n' });
  assert.deepEqual([...buildFacts(r.dir, ['checks/**']).buildsWithoutTests], ['SL-003']);
});

test('a strict slice that brought in another closed one closes: those tests came audited', (t) => {
  const r = inside(t);
  writeFileSync(join(r.dir, S2), read(r.dir, S2).replace(/^depends_on: .*\n/m, ''));
  if (loadProject(r.dir).slices.find((s) => s.data.id === 'SL-002').data.status === 'planned') approveSlice(r.dir, 'SL-002', 'owner');
  r.commit('chore: settings', { 'tests/shared.test.ts': 'shared\n', '.sddpp/active.json': '{"slice":null,"phase":null}\n' });
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  r.git('worktree', 'add', '-q', '-b', 'second', join(base, 'second'));
  const dir = join(base, 'second', INSIDE);
  const commit = (where, subject, path, text) => {
    mkdirSync(dirname(join(where, path)), { recursive: true });
    writeFileSync(join(where, path), text);
    git(where, 'add', '--', path);
    git(where, 'commit', '-qm', subject);
    return git(where, 'rev-parse', 'HEAD');
  };
  const cycle = (where, id, test, name) => {
    start(where, id);
    const red = commit(where, `red(${id}): tests`, test, `${name}\n`);
    approveRed(where, 'owner');
    return audit([{ sha: red, kind: 'red' }, { sha: commit(where, `green(${id}): code`, `src/${name}.ts`, `${name}\n`), kind: 'green' }]);
  };
  const second = cycle(dir, 'SL-002', 'tests/two.test.ts', 'two');
  finish(r.dir, 'SL-001', cycle(r.dir, 'SL-001', 'tests/shared.test.ts', 'one'));
  r.commit('chore(SL-001): close slice', {});
  git(dir, 'merge', '-q', '--autostash', '--no-edit', 'main');
  finish(dir, 'SL-002', second);
  assert.deepEqual(errors(dir), []);
});

test('ppc parallel: a slice gets its folder, closes in it and goes to main, and uncommitted plans are named', (t) => {
  const p = project(t, { inside: INSIDE });
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  const base = head(p.dir);
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.notEqual(head(p.dir), base);
  assert.ok(existsSync(join(p.dir, 'public/SL-003.ts')));
  assert.equal(existsSync(f), false);
  assert.deepEqual(errors(p.dir), []);
  writeFileSync(join(p.dir, '.architect/note.md'), 'x\n');
  assert.match(ppc(p.dir, 'parallel', 'start', 'SL-004').stderr, /(^|[\s,:])\.architect\/note\.md/);
});

// ── the seal of the state ─────────────────────────────────────────

const GUARD = fileURLToPath(new URL('../../../sdd-pp/extension/sddpp-guard/scripts/python/guard.py', import.meta.url));
const guard = (dir, tool_name, tool_input) => spawnSync('python3', ['-I', GUARD], { input: JSON.stringify({ tool_name, cwd: dir, tool_input }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
const writes = (dir, path) => guard(dir, 'Write', { file_path: join(dir, path), content: 'x\n' });

test('the state is sealed under the name of the folder, and ppc and the guard see a change made by another hand', (t) => {
  const { r } = strict(t);
  assert.equal(sealPath(r.dir), join(realpathSync(r.top), '.git/sddpp', INSIDE, 'state.seal'));
  assert.ok(existsSync(sealPath(r.dir)), 'ppc wrote it');
  assert.match(writes(r.dir, 'tests/one.test.ts').stderr, /GREEN phase/);
  writeFileSync(join(r.dir, '.sddpp/active.json'), `${JSON.stringify({ slice: 'SL-001', phase: 'red' })}\n`);
  assert.match(writes(r.dir, 'tests/one.test.ts').stderr, /changed outside ppc/);
  assert.throws(() => approveRed(r.dir, 'reviewer'), (e) => /changed outside ppc/.test(e.message) && e.message.includes(sealPath(r.dir)));
});

test('the seal of a folder is not written or removed by hand, and in a worktree it is that worktree\'s', (t) => {
  const { r } = strict(t);
  for (const command of [`rm "${sealPath(r.dir)}"`, 'rm ../../.git/sddpp/apps/*/state.seal', 'rm -r ../../.git/sddpp/']) assert.match(guard(r.dir, 'Bash', { command }).stderr, /seal of the state/, command);
  assert.match(guard(r.dir, 'Write', { file_path: sealPath(r.dir), content: 'x' }).stderr, /seal of the state/);
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'ppc-tree-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  inside(t).git('worktree', 'add', '-q', '-b', 'w', join(base, 'w'));
  const dir = join(base, 'w', INSIDE);
  start(dir, 'SL-001');
  assert.equal(sealPath(dir), join(git(dir, 'rev-parse', '--absolute-git-dir'), 'sddpp', INSIDE, 'state.seal'));
  assert.ok(existsSync(sealPath(dir)));
  writeFileSync(join(dir, '.sddpp/active.json'), `${JSON.stringify({ slice: 'SL-001', phase: 'green' })}\n`);
  assert.match(writes(dir, 'tests/one.test.ts').stderr, /changed outside ppc/);
});

// ── the CI ────────────────────────────────────────────────────────

test('the CI file goes at the top of the repository, where the host reads it, with the project\'s folder in its commands', (t) => {
  for (const [choice, folder, path, job] of [['github', 'web', '.github/workflows/pp-web.yml', 'pp-web'], ['github', INSIDE, '.github/workflows/pp-apps-mi-a-adido.yml', 'pp-apps-mi-a-adido'], ['gitlab', INSIDE, '.gitlab-ci.yml', 'pp-apps-mi-a-adido']]) {
    const r = repo(t, { inside: folder });
    // what ppc init wrote before: a file that the host does not read, and with it there ppc said nothing
    r.commit('chore: CI', { '.sddpp/standards.yaml': read(r.dir, '.sddpp/standards.yaml').replace('choice: local', `choice: ${choice}`), [choice === 'github' ? '.github/workflows/pp.yml' : '.gitlab-ci.yml']: 'pp: check-git\n' });
    assert.ok(ciWarning(r.dir).includes(`${path} at the top of the repository is missing`), ciWarning(r.dir));
    assert.match(ciWarning(r.dir), /own folder is not read by/);
    const env = { probe: (cmd, args, options) => (args.includes('get-url') ? { status: 0, stdout: 'https://github.com/someone/pp-suite.git\n' } : spawnSync(cmd, args, { encoding: 'utf8', ...options })), home: r.top, pathDirs: [], suite: fileURLToPath(new URL('../../../', import.meta.url)) };
    const step = installPlan(r.dir, env).steps.find((s) => s.id === 'ci-workflow');
    assert.equal(step.target, join(realpathSync(r.top), path));
    const doc = parseYaml(step.content);
    const commands = choice === 'github' ? doc.jobs[job].steps.map((s) => s.run).filter(Boolean) : doc[job].script;
    // the commands themselves, run at the top as the host does, with this ppc in the place of the copy they would fetch
    const bin = (c) => c.replace('.pp-suite/tools/ppc/bin/ppc.mjs', CLI);
    for (const c of ['validate', 'check-git']) {
      const run = spawnSync('sh', ['-c', bin(commands.find((x) => x.includes(`ppc.mjs ${c}`)))], { cwd: r.top, encoding: 'utf8' });
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.match(run.stdout, /0 error\(s\)/);
    }
    const pin = /\$\((grep .*)\)/.exec(commands.find((x) => x.includes('grep')))[1];
    r.write({ '.sddpp/ppc-version': `${'b'.repeat(40)}\n` });
    assert.equal(spawnSync('sh', ['-c', pin], { cwd: r.top, encoding: 'utf8' }).stdout.trim(), 'b'.repeat(40));
    mkdirSync(dirname(step.target), { recursive: true });
    writeFileSync(step.target, step.content);
    const scans = installPlan(r.dir, env).steps.find((s) => s.id === 'ci-security');
    if (scans) writeFileSync(scans.target, scans.content);
    assert.equal(ciWarning(r.dir), scans ? '' : 'pp-suite WARNING: nothing in the CI looks for secrets or vulnerable dependencies: ppc init says the lines to add.');
    assert.ok(projectFacts(r.dir).ciConfig.length);
    if (choice === 'gitlab') {
      writeFileSync(step.target, 'pp: { script: [ppc check-git other] }\n');
      assert.match(ciWarning(r.dir), /does not run ppc check-git/, 'it is the pipeline of another project');
    }
  }
});
