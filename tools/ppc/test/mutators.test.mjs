import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MUTATORS, measureFiles } from '../src/mutators/index.mjs';
import { keeping, putBack } from '../src/mutators/keep.mjs';
import { runMutation, sliceProductionFiles, strykerRunner } from '../src/mutation.mjs';
import { repo } from './helpers.mjs';

const mutant = (status, line = 1) => ({ status, mutatorName: 'X', replacement: 'y', location: { start: { line, column: 1 }, end: { line, column: 2 } } });
const report = (files) => ({ schemaVersion: '1.0', thresholds: { high: 80, low: 60 }, files: Object.fromEntries(Object.entries(files).map(([f, mutants]) => [f, { language: 'x', source: '', mutants }])) });
const put = (dir, files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); } };

/** A tool that is only for these tests: it takes `.zig` files (no real one does) and answers what `run` says. */
const fake = (over = {}) => ({ id: 'fake', name: 'Fake', languages: ['Zig'], extensions: ['.zig'], place: () => '', ready: () => null, run: (place, files) => report(Object.fromEntries(files.map((f) => [f, [mutant('Killed')]]))), ...over });

// ── what every tool owes ─────────────────────────────────────────
/** One real report per tool, cut down, and what must be read in it: a tool cannot be added without its own. */
const CASES = {
  stryker: { file: 'src/price.js' },
};
test('every tool says its name, licence, languages and how to install it, and has a case here', () => {
  assert.deepEqual(MUTATORS.map((m) => m.id).sort(), Object.keys(CASES).sort());
  for (const m of MUTATORS) {
    for (const key of ['name', 'version', 'licence', 'home']) assert.equal(typeof m[key], 'string', `${m.id}.${key}`);
    assert.ok(m.languages.length && m.extensions.every((e) => /^\.\w+$/.test(e)), m.id);
    for (const key of ['place', 'ready', 'run', 'setup']) assert.equal(typeof m[key], 'function', `${m.id}.${key}`);
  }
  const all = MUTATORS.flatMap((m) => m.extensions);
  assert.equal(new Set(all).size, all.length, 'two tools take the same extension');
});

test('every tool, when it is not there, says so by name: it never gives a score', (t) => {
  for (const m of MUTATORS) {
    const { dir } = repo(t);
    const { file } = CASES[m.id];
    put(dir, { [file]: 'x\n' });
    const env = process.env.PATH;
    process.env.PATH = `${dir}/bin`;
    put(dir, { 'bin/git': `#!/bin/sh\nPATH='${env}' exec git "$@"\n` });
    chmodSync(join(dir, 'bin/git'), 0o755);
    try {
      const out = measureFiles(dir, [file]);
      assert.deepEqual(out.report.files, {});
      assert.equal(out.unknown.length, 1, m.id);
      assert.equal(out.unknown[0].missing, true, m.id);
      assert.match(out.unknown[0].why, new RegExp(m.name.replace(/[.+]/g, '\\$&')));
    } finally {
      process.env.PATH = env;
    }
  }
});

// ── several tools, one result ────────────────────────────────────
test('two languages in one slice: one result, and the one that could not be measured is named', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'x', 'b.nim': 'x' });
  const other = fake({ id: 'other', name: 'Other', languages: ['Nim'], extensions: ['.nim'], ready: () => 'Other is not in this project' });
  const out = runMutation(dir, ['a.zig', 'b.nim'], undefined, { mutators: [fake(), other] });
  assert.equal(out.score, 1);
  assert.deepEqual(out.unknown, [{ tool: 'other', languages: ['Nim'], files: ['b.nim'], missing: true, why: 'Other is not in this project' }]);
});

test('a tool that fails, or whose report cannot be read, is not known: neither 0 nor 1', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'x' });
  for (const run of [() => { throw new Error('the tests already fail'); }, () => ({}), () => null, () => ({ files: { 'a.zig': {} } }), () => ({ files: { 'a.zig': { mutants: [{ status: 'Killed' }, { status: 'Survived' }] } } })]) {
    const out = runMutation(dir, ['a.zig'], undefined, { mutators: [fake({ run })] });
    assert.equal(out.score, null);
    assert.equal(out.unknown.length, 1);
    assert.equal(out.unknown[0].missing, false);
  }
});

test('only the files that were asked for count, and one with no change tried is said', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'x', 'b.zig': 'x', 'c.zig': 'x' });
  const run = () => report({ [join(dir, 'a.zig')]: [mutant('Survived', 3)], 'c.zig': [mutant('Killed')], '../out.zig': [mutant('Killed')] });
  const out = runMutation(dir, ['a.zig', 'b.zig'], undefined, { mutators: [fake({ run })] });
  assert.equal(out.score, 0);
  assert.deepEqual(out.survivors.map((s) => [s.file, s.line]), [['a.zig', 3]]);
  assert.deepEqual(out.untouched, ['b.zig']);
});

test('a report that speaks only of other files is not known', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'x' });
  const out = runMutation(dir, ['a.zig'], undefined, { mutators: [fake({ run: () => report({ 'src/a.zig': [mutant('Killed')] }) })] });
  assert.equal(out.score, null);
  assert.match(out.unknown[0].why, /src\/a\.zig/);
});

test('files of two packages run each in its own folder, and come back with the names of the project', (t) => {
  const { dir } = repo(t);
  put(dir, { 'one/a.zig': 'x', 'two/b.zig': 'x' });
  const seen = [];
  const tool = fake({ place: (root, f) => f.split('/')[0], run: (place, files) => (seen.push([place, files]), report({ [files[0]]: [mutant('Killed')] })) });
  const out = runMutation(dir, ['one/a.zig', 'two/b.zig'], undefined, { mutators: [tool] });
  assert.deepEqual(seen, [[join(dir, 'one'), ['a.zig']], [join(dir, 'two'), ['b.zig']]]);
  assert.equal(out.killed, 2);
  assert.equal(out.unknown, undefined);
});

// ── the command a project registers ──────────────────────────────
const SCRIPT = (body) => `import { writeFileSync } from 'node:fs';\nconst files = process.env.PP_MUTATION_FILES.split('\\n');\n${body}\n`;
test('the command of the project goes before any tool, gets the files and where to write, and may end badly', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'x', 'b.weird': 'x', 'm.mjs': SCRIPT("writeFileSync(process.env.PP_MUTATION_REPORT, JSON.stringify({ files: Object.fromEntries(files.map((f) => [f, { mutants: [{ status: 'Killed' }] }])) })); process.exit(3);") });
  const out = runMutation(dir, ['a.zig', 'b.weird'], undefined, { command: `${process.execPath} m.mjs`, mutators: [fake({ run: () => assert.fail('the command goes first') })] });
  assert.equal(out.score, 1);
  assert.equal(out.killed, 2);
});

test('a command that writes no report is not known, and what it printed goes to a file, not to the screen', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'x', 'm.mjs': SCRIPT("console.log('hunter2'); process.exit(1);") });
  const out = runMutation(dir, ['a.zig'], undefined, { command: `${process.execPath} m.mjs` });
  assert.equal(out.score, null);
  assert.match(out.unknown[0].why, /no report.*exit 1/s);
  assert.doesNotMatch(out.unknown[0].why, /hunter2/);
  assert.match(readFileSync(/log: (\S+)/.exec(out.unknown[0].why)[1], 'utf8'), /hunter2/);
});

// ── the files stay as they were ──────────────────────────────────
test('a file a tool leaves changed is put back, also when the tool fails, and what it had is kept', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'good\n' });
  chmodSync(join(dir, 'a.zig'), 0o755);
  const run = () => { writeFileSync(join(dir, 'a.zig'), 'bad\n'); throw new Error('cut'); };
  const out = runMutation(dir, ['a.zig'], undefined, { mutators: [fake({ run })] });
  assert.equal(readFileSync(join(dir, 'a.zig'), 'utf8'), 'good\n');
  assert.deepEqual(out.restored.files, ['a.zig']);
  assert.equal(readFileSync(join(out.restored.found, 'a.zig'), 'utf8'), 'bad\n');
});

test('after a cut that nothing could catch, nothing runs until the files are put back', (t) => {
  const { dir } = repo(t);
  put(dir, { 'a.zig': 'good\n' });
  assert.throws(() => keeping(dir, ['a.zig'], () => { writeFileSync(join(dir, 'a.zig'), 'bad\n'); throw new Error('stop'); }, { finish: () => {} }), /stop/);
  assert.equal(readFileSync(join(dir, 'a.zig'), 'utf8'), 'bad\n');
  assert.throws(() => runMutation(dir, ['a.zig'], undefined, { mutators: [fake()] }), /a\.zig[\s\S]*ppc mutation --restore/);
  assert.deepEqual(putBack(dir).files, ['a.zig']);
  assert.equal(readFileSync(join(dir, 'a.zig'), 'utf8'), 'good\n');
  assert.equal(putBack(dir), null, 'once');
  assert.equal(runMutation(dir, ['a.zig'], undefined, { mutators: [fake()] }).score, 1);
});

test('nothing is left in the project or in git once a run ends', (t) => {
  const { dir, git } = repo(t);
  put(dir, { 'a.zig': 'x' });
  git('add', '-A'); git('commit', '-q', '-m', 'x');
  runMutation(dir, ['a.zig'], undefined, { mutators: [fake({ run: (place, files, out) => (writeFileSync(join(out, 'r.json'), '{}'), report({ 'a.zig': [mutant('Killed')] })) })] });
  assert.equal(git('status', '--porcelain').toString().trim(), '');
  const left = existsSync(join(dir, '.git/sddpp')) ? readdirSync(join(dir, '.git/sddpp')).filter((f) => /^mutat/.test(f)) : [];
  assert.deepEqual(left, []);
});

// ── Stryker ──────────────────────────────────────────────────────
/** A Stryker that writes down how it was called and reports one killed change in each file it was given. */
const STRYKER = `#!/usr/bin/env node
const fs = require('fs');
const at = process.argv.indexOf('--mutate');
const files = process.argv[at + 1].split(',').map((f) => f.replace(/\\[(.)\\]/g, '$1'));
fs.writeFileSync('called.json', JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }));
fs.mkdirSync('reports/mutation', { recursive: true });
fs.writeFileSync('reports/mutation/mutation.json', JSON.stringify({ files: Object.fromEntries(files.map((f) => [f, { mutants: [{ status: 'Killed' }] }])) }));
`;
function withStryker(dir, folder = '') {
  put(join(dir, folder), { 'node_modules/@stryker-mutator/core/package.json': '{}', 'node_modules/.bin/stryker': STRYKER });
  chmodSync(join(dir, folder, 'node_modules/.bin/stryker'), 0o755);
}
const called = (dir) => JSON.parse(readFileSync(join(dir, 'called.json'), 'utf8'));

test('Stryker: a path with brackets is not read as a pattern (Next.js names its folders [id] and (group))', (t) => {
  const { dir } = repo(t);
  withStryker(dir);
  put(dir, { 'app/(shop)/[id]/page.tsx': 'x' });
  const out = runMutation(dir, ['app/(shop)/[id]/page.tsx']);
  assert.equal(called(dir).args[called(dir).args.indexOf('--mutate') + 1], 'app/[(]shop[)]/[[]id[]]/page.tsx');
  assert.equal(out.score, 1);
});

test('Stryker: in a repository of packages each file runs where its own configuration is, with the Stryker of the top', (t) => {
  const { dir } = repo(t);
  withStryker(dir);
  put(dir, { 'packages/a/stryker.config.json': '{}', 'packages/a/src/x.ts': 'x', 'packages/b/stryker.config.mjs': '', 'packages/b/src/y.ts': 'x' });
  const out = runMutation(dir, ['packages/a/src/x.ts', 'packages/b/src/y.ts']);
  assert.equal(out.killed, 2);
  assert.match(called(join(dir, 'packages/a')).cwd, /packages\/a$/);
  assert.match(called(join(dir, 'packages/b')).cwd, /packages\/b$/);
});

test('Stryker: named in package.json and not installed says to install, and does not run', (t) => {
  const { dir } = repo(t);
  put(dir, { 'package.json': JSON.stringify({ devDependencies: { '@stryker-mutator/core': '10.3.0' } }), 'src/a.js': 'x' });
  const out = runMutation(dir, ['src/a.js']);
  assert.equal(out.score, null);
  assert.match(out.unknown[0].why, /not installed/);
});

test('Stryker: a report of an earlier run is never read', (t) => {
  const { dir } = repo(t);
  withStryker(dir);
  put(dir, { 'src/a.js': 'x', 'node_modules/.bin/stryker': '#!/bin/sh\necho "There were failed tests in the initial test run."\nexit 1\n', 'reports/mutation/mutation.json': JSON.stringify(report({ 'src/a.js': [mutant('Killed')] })) });
  const out = runMutation(dir, ['src/a.js']);
  assert.equal(out.score, null);
  assert.match(out.unknown[0].why, /failed tests in the initial/);
  assert.throws(() => strykerRunner(dir, ['src/a.js']), /no report/, 'the experiment (tools/eval) needs it to throw');
});

test('sliceProductionFiles: with a command of the project, code in any language counts', (t) => {
  const { dir, commit } = repo(t);
  const sha = commit('build', { 'src/a.scala': 'x\n', 'src/b.js': 'x\n', 'README.md': 'x\n' });
  assert.deepEqual(sliceProductionFiles(dir, [{ sha }]), ['src/b.js']);
  assert.deepEqual(sliceProductionFiles(dir, [{ sha }], [], [], { any: true }), ['src/a.scala', 'src/b.js']);
});
