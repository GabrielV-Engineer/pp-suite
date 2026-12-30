import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setPace, start } from '../src/lifecycle.mjs';
import { close, code, errors, git, head, ppc, project, put, refused } from './joinproject.mjs';

// docs/parallel-plan.md, PAR-11: a closed slice goes to the local main branch only when everything passes.

test('a closed slice goes to main with a merge commit, its captures are kept, its folder goes and its branch stays', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  put(f, { '.sddpp/ui-checks/SL-003/SCR-01.png': 'picture' });
  const tip = git(f, 'rev-parse', 'HEAD');
  const base = head(p.dir);
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(git(p.dir, 'log', '-1', '--format=%P', 'main').split(' '), [base, tip]);
  assert.match(git(p.dir, 'log', '-1', '--format=%s', 'main'), /^merge\(SL-003\): /);
  assert.ok(existsSync(join(p.dir, 'public/SL-003.ts')));
  assert.equal(git(p.dir, 'status', '--porcelain'), '');
  assert.deepEqual(errors(p.dir), []);
  assert.equal(readFileSync(join(p.dir, '.sddpp/ui-checks/SL-003/SCR-01.png'), 'utf8'), 'picture');
  assert.equal(existsSync(f), false);
  assert.equal(git(p.dir, 'rev-parse', 'slice/SL-003'), tip);
  assert.match(ppc(p.dir, 'parallel', 'finish', 'SL-003').stderr, /no folder/);
});

test('two slices built at once: the second brings the first in, the tests run with both, and it joins', (t) => {
  const p = project(t, { ids: ['SL-003', 'SL-004'], suite: 'ls public src > node_modules/seen 2>/dev/null; cp node_modules/seen "$PP_MAIN_FOLDER/../seen-$PP_SLICE"; exit 0' });
  for (const id of ['SL-003', 'SL-004']) mkdirSync(join(p.folder(id), 'node_modules'));
  close(p.folder('SL-003'), 'SL-003', code('SL-003'));
  assert.equal(ppc(p.dir, 'parallel', 'finish', 'SL-003').status, 0);
  close(p.folder('SL-004'), 'SL-004', code('SL-004'));
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-004');
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(join(p.base, 'seen-SL-004'), 'utf8'), /SL-003\.ts[\s\S]*SL-004\.ts/, 'the tests ran with both');
  assert.deepEqual(errors(p.dir), []);
});

test('it refuses while the slice is not closed, has something uncommitted, or the main folder is not ready', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  refused(p, 'SL-003', /not closed/);
  close(f, 'SL-003', code('SL-003'));
  put(f, { 'loose.txt': 'x' });
  refused(p, 'SL-003', /loose\.txt/);
  rmSync(join(f, 'loose.txt'));
  put(p.dir, { 'test.sh': 'exit 0 # changed\n' });
  refused(p, 'SL-003', /test\.sh/);
  git(p.dir, 'checkout', '-q', 'test.sh');
  git(p.dir, 'switch', '-qc', 'other');
  refused(p, 'SL-003', /main branch/);
  git(p.dir, 'switch', '-q', 'main');
  assert.match(ppc(f, 'parallel', 'finish', 'SL-003').stderr, /main folder/);
  assert.match(ppc(p.dir, 'parallel', 'finish').stderr, /name (one|the) slice/);
  writeFileSync(join(p.dir, '.sddpp/parallel.yaml'), 'pace: manual\ndecided_by: Owner\ndecided_on: 2026-12-30\n');
  refused(p, 'SL-003', /manual/);
  git(p.dir, 'checkout', '-q', '.sddpp/parallel.yaml');
  start(p.dir, 'SL-001');
  refused(p, 'SL-003', /SL-001 is in progress/);
});

test('a project that joins by pull request is told so, and nothing is joined; once it is merged there, only the folder goes', (t) => {
  for (const choice of ['branch-per-slice-pr', 'branch-per-slice-squash']) {
    const p = project(t, { standards: `standards:\n  - id: git\n    decision: adopt\n    choice: ${choice}\n    decided_by: Owner\n    decided_on: 2026-12-30\n` });
    close(p.folder('SL-003'), 'SL-003', code('SL-003'));
    assert.match(refused(p, 'SL-003', /pull request/).stderr, choice.endsWith('pr') ? /\/pp-pr SL-003/ : /slice\/SL-003/);
    const listed = () => JSON.parse(ppc(p.dir, 'parallel', '--json').stdout).finish;
    assert.deepEqual(listed(), [], 'not offered before it is merged');
    if (!choice.endsWith('pr')) continue;
    git(p.dir, 'merge', '-q', '--no-ff', '--no-edit', 'slice/SL-003');
    const merged = head(p.dir);
    assert.deepEqual(listed(), ['SL-003']);
    const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
    assert.equal(r.status, 0, r.stderr);
    assert.equal(head(p.dir), merged, 'nothing more is joined');
    assert.equal(existsSync(p.folder('SL-003')), false);
  }
});

test('a git rule in the words of the person is not guessed', (t) => {
  const p = project(t, { standards: 'standards:\n  - id: git\n    decision: adopt\n    choice: custom\n    details: Ana merges on Fridays\n    decided_by: Owner\n    decided_on: 2026-12-30\n' });
  close(p.folder('SL-003'), 'SL-003', code('SL-003'));
  refused(p, 'SL-003', /Ana merges on Fridays/);
});

test('a conflict is undone, its files are named, and main never sees it', (t) => {
  const p = project(t);
  close(p.folder('SL-003'), 'SL-003', { ...code('SL-003'), 'shared.txt': 'slice\n' });
  put(p.dir, { 'shared.txt': 'main\n' });
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'other work');
  refused(p, 'SL-003', /conflicts with main[\s\S]*shared\.txt/);
});

test('a conflict in the generated map alone is drawn again and does not stop it', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  ppc(f, 'map');
  close(f, 'SL-003', code('SL-003'));
  appendFileSync(join(f, '.sddpp/map/map.md'), 'slice\n');
  git(f, 'commit', '-qam', 'chore(SL-003): map');
  put(p.dir, { '.sddpp/map/map.md': 'main\n' });
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'map');
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 0, r.stderr);
  assert.match(readFileSync(join(p.dir, '.sddpp/map/map.md'), 'utf8'), /mermaid/);
  assert.doesNotMatch(readFileSync(join(p.dir, '.sddpp/map/map.md'), 'utf8'), /<<<<|^main$|^slice$/m);
});

test('a test that fails stops it, and what it printed is in a file and not on the screen', (t) => {
  const p = project(t, { suite: 'echo S3CR3T; exit 3' });
  close(p.folder('SL-003'), 'SL-003', code('SL-003'));
  const r = refused(p, 'SL-003', /tests/);
  assert.ok(!(r.stdout + r.stderr).includes('S3CR3T'));
  assert.ok(readFileSync(/\S+test\.log/.exec(r.stderr)[0], 'utf8').includes('S3CR3T'));
});

test('with no test command it does not join, and ppc ask test offers the one the project has', (t) => {
  const p = project(t);
  close(p.folder('SL-003'), 'SL-003', code('SL-003'));
  writeFileSync(join(p.dir, '.sddpp/parallel.yaml'), 'pace: assisted\ndecided_by: Owner\ndecided_on: 2026-12-30\n');
  refused(p, 'SL-003', /ppc ask test/);
  const labels = () => JSON.parse(ppc(p.dir, 'ask', 'test').stdout).questions[0].options.map((o) => o.label);
  put(p.dir, { 'package.json': '{"scripts":{"test":"node --test"}}' });
  assert.ok(labels()[0].endsWith(' — ppc pace --test "npm test"'), labels()[0]);
  assert.ok(!labels().some((l) => l.includes('--no-test')), 'there is no way to join without tests');
  assert.notEqual(ppc(p.dir, 'pace', '--no-test').status, 0);
  assert.throws(() => setPace(p.dir, [], { by: 'Owner', test: false }), /--test/);
  assert.equal(ppc(p.dir, 'pace', '--test', 'npm test', '--by', 'Owner').status, 0);
  assert.equal(JSON.parse(ppc(p.dir, 'pace', '--json').stdout).test, 'npm test');
});

test('an error of check-git stops it before main moves', (t) => {
  const p = project(t);
  const f = p.folder('SL-003');
  close(f, 'SL-003', code('SL-003'));
  put(f, { 'public/late.ts': 'late\n' });
  git(f, 'add', '-A');
  git(f, 'commit', '-qm', 'build(SL-003): after the close');
  refused(p, 'SL-003', /C10/);
});

test('if main moves while the tests run, main keeps what it got, and running it again joins', (t) => {
  const p = project(t, { suite: 'test -e ../once || { touch ../once; git -C "$PP_MAIN_FOLDER" commit -q --allow-empty -m moved; }' });
  close(p.folder('SL-003'), 'SL-003', code('SL-003'));
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /again/);
  assert.equal(git(p.dir, 'log', '-1', '--format=%s', 'main'), 'moved');
  assert.ok(existsSync(p.folder('SL-003')));
  const again = ppc(p.dir, 'parallel', 'finish', 'SL-003');
  assert.equal(again.status, 0, again.stderr);
  assert.match(git(p.dir, 'log', '--format=%s', 'main'), /^moved$/m);
});

test('when the main branch brings other dependencies, they are installed before the tests', (t) => {
  const p = project(t);
  close(p.folder('SL-003'), 'SL-003', code('SL-003'));
  writeFileSync(join(p.dir, '.sddpp/parallel.yaml'), readFileSync(join(p.dir, '.sddpp/parallel.yaml'), 'utf8').replace('install: false', 'install: touch node_modules_ready').replace('sh test.sh', 'test -e node_modules_ready'));
  refused(p, 'SL-003', /tests/);
  put(p.dir, { 'package-lock.json': '{}\n', '.gitignore': `${readFileSync(join(p.dir, '.gitignore'), 'utf8')}node_modules_ready\n` });
  git(p.dir, 'add', '-A');
  git(p.dir, 'commit', '-qm', 'a new dependency');
  const r = ppc(p.dir, 'parallel', 'finish', 'SL-003', '--keep-folder');
  assert.equal(r.status, 0, r.stderr);
});
