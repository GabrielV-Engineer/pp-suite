import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { changedFiles, renderChanges, renderAllChanges } from '../src/changed.mjs';
import { decideStandard, start } from '../src/lifecycle.mjs';
import { CLI, lines, repo } from './helpers.mjs';

// When a slice closes, the person gets the files it changed as links, from git and not from the agent's memory: the code first, the tests
// that already existed and were changed named, and nothing deleted left out.

const file = (path, status = 'modified', added = 1, removed = 0, extra = {}) => ({ path, status, added, removed, kind: 'code', exists: status !== 'deleted', ...extra });
const testFile = (path, status, added = 1, removed = 0) => file(path, status, added, removed, { kind: 'test' });
const short = (files, missing = []) => renderChanges('SL-001', { files, missing });
const by = (changes) => Object.fromEntries(changes.files.map((f) => [f.path, f]));

test('changedFiles: the net result of the commits, whatever order the audit names them in', (t) => {
  const r = repo(t);
  r.commit('before', { 'src/old.ts': lines(4), 'src/kept.ts': lines(2), 'src/back.ts': lines(2) });
  rmSync(join(r.dir, 'src/back.ts'));
  const a = r.commit('one', { 'src/new.ts': lines(3), 'src/brief.ts': lines(1), 'src/kept.ts': lines(3) });
  rmSync(join(r.dir, 'src/old.ts'));
  rmSync(join(r.dir, 'src/brief.ts'));
  const b = r.commit('two', { 'src/new.ts': lines(5), 'src/back.ts': lines(3) });
  for (const order of [[a, b], [b, a]]) {
    const got = by(changedFiles(r.dir, order.map((sha) => ({ sha }))));
    assert.deepEqual(Object.fromEntries(Object.entries(got).map(([p, f]) => [p, f.status])), { 'src/back.ts': 'modified', 'src/kept.ts': 'modified', 'src/new.ts': 'created', 'src/old.ts': 'deleted' });
    assert.deepEqual([got['src/new.ts'].added, got['src/new.ts'].removed], [5, 0]);
  }
});

test('changedFiles: code, tests, documentation and generated files apart; the records of ppc left out', (t) => {
  const r = repo(t);
  const sha = r.commit('all', {
    'src/a.ts': 'a\n', 'tests/a.test.ts': 'a\n', 'checks/b.ts': 'b\n', 'docs/a.md': 'a\n', 'NOTES.md': 'a\n', 'src/README.md': 'a\n', 'package-lock.json': '{}\n', '.sddpp/x.txt': 'x\n',
    'docs/conf.py': 'x\n', 'AGENTS.md': 'x\n', 'skills/pp/SKILL.md': 'x\n',
  });
  const got = by(changedFiles(r.dir, [{ sha }], { tests: ['checks/**'] }));
  assert.deepEqual(Object.fromEntries(Object.entries(got).map(([p, f]) => [p, f.kind])), {
    'AGENTS.md': 'code', 'NOTES.md': 'docs', 'checks/b.ts': 'test', 'docs/a.md': 'docs', 'docs/conf.py': 'code', 'package-lock.json': 'generated',
    'skills/pp/SKILL.md': 'code', 'src/README.md': 'docs', 'src/a.ts': 'code', 'tests/a.test.ts': 'test',
  }, 'what an agent obeys (AGENTS.md, a skill) is code, not documentation');
});

test('changedFiles: a commit that is not in this clone is named, not skipped in silence', (t) => {
  const r = repo(t);
  const sha = r.commit('one', { 'src/a.ts': 'a\n' });
  const gone = 'd'.repeat(40);
  const got = changedFiles(r.dir, [{ sha }, { sha: gone }]);
  assert.deepEqual(got.missing, [gone]);
  assert.match(renderChanges('SL-001', got), /not in this clone.*dddddddddd/);
});

test('a long slice: the three code files with most changed lines first, the rest by folder, each file once', () => {
  const out = short([
    file('src/a.ts', 'modified', 5, 5), file('src/b.ts', 'created', 90), file('src/c.ts', 'modified', 1), file('src/d.ts', 'created', 30), file('ui/e.ts', 'modified', 20, 1),
    file('ui/f.ts', 'modified', 2), file('src/gone.ts', 'deleted', 0, 400),
    file('docs/x.md', 'modified', 500, 0, { kind: 'docs' }),
  ]);
  assert.match(out, /^\*\*SL-001: 7 code files\*\* \(2 created, 4 modified, 1 deleted\) · \+148 −406$/m);
  const top = out.split('**Start with**')[1].split('**The rest')[0];
  assert.deepEqual([...top.matchAll(/\]\((.*?)\)/g)].map((m) => m[1]), ['src/b.ts', 'src/d.ts', 'ui/e.ts']);
  assert.match(top, /1\. \[b\.ts\]\(src\/b\.ts\) · created · \+90 −0/);
  assert.match(out, /^- `src\/`: \[a\.ts\]\(src\/a\.ts\) · \[c\.ts\]\(src\/c\.ts\)$/m);
  assert.match(out, /^- `ui\/`: \[f\.ts\]\(ui\/f\.ts\)$/m);
  assert.match(out, /^\*\*Deleted:\*\* `src\/gone\.ts`$/m);
  assert.match(out, /^\*\*Documentation:\*\* 1 modified$/m);
  for (const p of ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'ui/e.ts', 'ui/f.ts', 'src/gone.ts']) assert.equal(out.split(/[(`)]/).filter((x) => x === p).length, 1, p);
});

test('the state of a file is said once when all share it, and beside each new file otherwise', () => {
  const many = (status) => [1, 2, 3, 4, 5, 6].map((n) => file(`src/${n}.ts`, status, n));
  assert.match(short(many('created')), /\(all created\)/);
  assert.doesNotMatch(short(many('created')), /\(new\)/);
  const mixed = short([...many('modified'), file('src/0.ts', 'created', 1)]);
  assert.match(mixed, /\[0\.ts\]\(src\/0\.ts\) \(new\)/);
});

test('a small slice is one plain list', () => {
  const out = short([file('src/a.ts', 'modified', 2, 1), file('b.ts', 'created', 9)]);
  assert.doesNotMatch(out, /Start with|The rest/);
  assert.match(out, /^- \[b\.ts\]\(b\.ts\) · created · \+9 −0$/m);
  assert.match(out, /^- \[src\/a\.ts\]\(src\/a\.ts\) · modified · \+2 −1$/m, 'without a folder heading the label is the whole path');
  assert.match(out, /^\*\*Deleted:\*\* none$/m);
  assert.match(out, /^\*\*Tests:\*\* none changed$/m);
  assert.doesNotMatch(out, /Documentation|Generated/);
});

test('tests: new ones are counted, existing ones that changed are named (three at most), deleted ones are always named', () => {
  const out = short([file('src/a.ts'), testFile('t/new.test.ts', 'created', 50), ...[1, 2, 3, 4].map((n) => testFile(`t/${n}.test.ts`, 'modified', n, n)), testFile('t/gone.test.ts', 'deleted', 0, 9)]);
  const row = out.match(/^\*\*Tests:\*\* .*$/m)[0];
  assert.match(row, /1 created · ⚠ 4 existing modified: \[4\.test\.ts\]\(t\/4\.test\.ts\) \+4 −4 · \[3\.test\.ts\].* · \[2\.test\.ts\].* and 1 more/);
  assert.match(row, /⚠ 1 deleted/);
  assert.match(out, /^\*\*Deleted:\*\* `t\/gone\.test\.ts`$/m);
});

test('names that markdown would break: the link still opens the file', () => {
  const out = short([file('src/__init__.py'), file('app/(group)/[id] page.tsx'), file('src/snake_case.py'), file('src/later.ts', 'modified', 1, 0, { exists: false })]);
  assert.match(out, /\[src\/\\_\\_init\\_\\_\.py\]\(src\/__init__\.py\)/);
  assert.match(out, /\]\(app\/%28group%29\/%5Bid%5D%20page\.tsx\)/);
  assert.match(out, /\[src\/snake_case\.py\]/);
  assert.match(out, /^- src\/later\.ts \(no longer there\)/m, 'a link to a file that is gone opens nothing');
});

test('the whole list names every file, tests and documentation included, and the command for the diff', () => {
  const files = [file('src/a.ts'), testFile('t/new.test.ts', 'created'), file('docs/x.md', 'modified', 1, 0, { kind: 'docs' }), file('uv.lock', 'modified', 1, 0, { kind: 'generated' }), file('src/z.ts', 'deleted', 0, 3)];
  const out = renderAllChanges({ files, missing: [], commits: ['a'.repeat(40), 'b'.repeat(40)] });
  for (const f of files) assert.ok(out.includes(f.path), f.path);
  assert.match(out, /git show aaaaaaaaaa bbbbbbbbbb/);
});

function closing(t) {
  const r = repo(t);
  const blueprint = join(r.dir, '.architect/blueprint.yaml');
  if (!/^default_mode:/m.test(readFileSync(blueprint, 'utf8'))) writeFileSync(blueprint, `${readFileSync(blueprint, 'utf8')}\ndefault_mode: light\n`);
  decideStandard(r.dir, 'git', { adopt: 'branch-per-slice', by: 'owner', today: '2026-12-28' });
  r.commit('chore: settings', {});
  start(r.dir, 'SL-001');
  r.git('switch', '-q', '-c', 'slice/SL-001');
  const files = { 'backend/src/a.ts': lines(3), 'tests/a.test.ts': lines(2) };
  r.write(files);
  r.git('add', '--', ...Object.keys(files));
  r.git('commit', '-q', '-m', 'build(SL-001): a');
  const input = join(r.dir, '.sddpp/audit-input.json');
  writeFileSync(input, JSON.stringify({ commits: [{ sha: r.git('rev-parse', 'HEAD'), kind: 'build' }], tests_added: 1, decisions: [], debt_created: [], deviations: [] }));
  const ppc = (...args) => spawnSync(process.execPath, [CLI, ...args, r.dir], { encoding: 'utf8' });
  return { r, ppc, input };
}

test('ppc finish prints the files of the slice, and ppc show prints all of them for a closed one', (t) => {
  const { ppc, input } = closing(t);
  assert.doesNotMatch(ppc('show', 'SL-001').stdout, /Files it changed/);
  const done = ppc('finish', 'SL-001', '--audit', input);
  assert.equal(done.status, 0, done.stderr);
  assert.doesNotThrow(() => JSON.parse(done.stdout.split('\n')[0]), 'the first line stays the result as JSON');
  assert.match(done.stdout, /\[backend\/src\/a\.ts\]\(backend\/src\/a\.ts\) · created · \+3 −0/);
  assert.match(done.stdout, /\*\*Tests:\*\* 1 created/);
  assert.match(done.stdout, /ppc show SL-001/);
  const card = ppc('show', 'SL-001').stdout;
  assert.match(card, /Files it changed/);
  assert.match(card, /\]\(tests\/a\.test\.ts\)/);
  assert.match(card, /git show [0-9a-f]{10}/);
});

test('the skills hand the list to the person as ppc printed it', () => {
  const read = (p) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  for (const p of ['sdd-pp/extension/sddpp-cycle/commands/audit.md', 'sdd-pp/skills/pp/SKILL.md']) {
    assert.match(read(p), /list of files `ppc finish` printed/, p);
    assert.match(read(p), /every link/, p);
  }
});
