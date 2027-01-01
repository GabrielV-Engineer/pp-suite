import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MUTATORS, measureFiles } from '../src/mutators/index.mjs';
import { fromCargo } from '../src/mutators/cargomutants.mjs';
import { configFor, fromCosmicRay } from '../src/mutators/cosmicray.mjs';
import { commonFolder, fromGremlins } from '../src/mutators/gremlins.mjs';
import { fromInfection } from '../src/mutators/infection.mjs';
import { fromMutant } from '../src/mutators/mutant.mjs';
import { classesOf, fromPit } from '../src/mutators/pit.mjs';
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
  strykernet: { file: 'Shop/Price.cs', project: { 'Shop.slnx': '' } },
  gremlins: { file: 'price/price.go', project: { 'go.mod': 'module x\n' } },
  pit: { file: 'src/main/java/shop/Price.java', project: { 'pom.xml': '<project/>' } },
  mull: { file: 'src/price.c' },
  'cosmic-ray': { file: 'shop/price.py' },
  'cargo-mutants': { file: 'src/price.rs', project: { 'Cargo.toml': '[package]\n' } },
  infection: { file: 'src/Price.php', project: { 'composer.json': '{}' } },
  muter: { file: 'Sources/Shop/Price.swift', project: { 'Package.swift': '' } },
  mutant: { file: 'lib/price.rb', project: { Gemfile: '' } },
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
    const { file, project } = CASES[m.id];
    put(dir, { [file]: 'x\n', ...project });
    const env = process.env.PATH;
    process.env.PATH = `${dir}/bin`;
    const { HOME } = process.env;
    process.env.HOME = dir; // some look in the folders of the person too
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
      process.env.HOME = HOME;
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

test('with Bazel, the tests go through it, and Stryker gets its variable to them', (t) => {
  const { dir } = repo(t);
  put(dir, { 'MODULE.bazel': '', 'package.json': '{"devDependencies":{"vitest":"4"}}', 'pyproject.toml': '' });
  const setup = (id) => MUTATORS.find((m) => m.id === id).setup(dir, { root: dir, place: '', files: [] }).write[0].content;
  assert.match(setup('stryker'), /"command": "bazel test --test_env=__STRYKER_ACTIVE_MUTANT__ </);
  assert.equal(JSON.parse(setup('stryker')).inPlace, true);
  assert.match(setup('cosmic-ray'), /test-command = "bazel test </);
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

// ── Stryker.NET, Gremlins, PIT ──────────────────────────────────
/** A program that writes down how it was called and does `body`, in a folder that goes first in the PATH while `work` runs. */
function withProgram(dir, name, body, work) {
  put(dir, { [`bin/${name}`]: `#!${process.execPath}\nconst fs = require('fs');\nconst args = process.argv.slice(2);\nconst after = (flag) => args[args.indexOf(flag) + 1];\nfs.appendFileSync(${JSON.stringify(join(dir, 'calls.jsonl'))}, JSON.stringify({ cwd: process.cwd(), args }) + '\\n');\n${body}\n` });
  chmodSync(join(dir, 'bin', name), 0o755);
  const env = process.env.PATH;
  process.env.PATH = `${dir}/bin:${env}`;
  try {
    return work();
  } finally {
    process.env.PATH = env;
  }
}
const calls = (dir) => readFileSync(join(dir, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('Stryker.NET: it runs where the solution is, and stops when a test already fails', (t) => {
  const { dir } = repo(t);
  put(dir, { 'api/Shop.slnx': '', 'api/.config/dotnet-tools.json': '{"tools":{"dotnet-stryker":{"version":"5.2.0"}}}', 'api/Shop/Price.cs': 'x', 'api/Other/Price.cs': 'x' });
  const body = `if (args[0] === 'stryker') { fs.mkdirSync(after('--output') + '/reports', { recursive: true }); fs.writeFileSync(after('--output') + '/reports/mutation-report.json', JSON.stringify({ files: { [process.cwd() + '/Shop/Price.cs']: { mutants: [{ status: 'Survived', location: { start: { line: 7 } } }, { status: 'Ignored' }] } } })); }`;
  const out = withProgram(dir, 'dotnet', body, () => runMutation(dir, ['api/Shop/Price.cs']));
  assert.deepEqual(out.survivors.map((s) => [s.file, s.line]), [['api/Shop/Price.cs', 7]]);
  const [restore, stryker] = calls(dir);
  assert.deepEqual(restore.args, ['tool', 'restore']);
  assert.match(stryker.cwd, /\/api$/);
  assert.equal(stryker.args[stryker.args.indexOf('--mutate') + 1], '**/Shop/Price.cs');
  assert.ok(stryker.args.includes('--break-on-initial-test-failure'));
});

test('C#: the files of a project of tests are not measured, whatever its folder is called', (t) => {
  const { dir, commit } = repo(t);
  const sha = commit('x', { 'Shop/Shop.csproj': '<Project/>', 'Shop/Price.cs': 'x', 'Shop.Tests/Shop.Tests.csproj': '<PackageReference Include="Microsoft.NET.Test.Sdk"/>', 'Shop.Tests/PriceTests.cs': 'x' });
  assert.deepEqual(sliceProductionFiles(dir, [{ sha }]), ['Shop/Price.cs']);
});

test('Stryker.NET with no solution: from each project of code, with the projects of tests that use it', (t) => {
  const { dir } = repo(t);
  const uses = (p) => `<Project><PackageReference Include="Microsoft.NET.Test.Sdk"/><ProjectReference Include="..\\\\${p}\\\\${p}.csproj" /></Project>`.replaceAll('\\\\', '\\');
  put(dir, { 'dotnet-tools.json': '{"tools":{"dotnet-stryker":{}}}', 'Shop/Shop.csproj': '', 'Shop/Price.cs': 'x', 'Tax/Tax.csproj': '', 'Tax/Rate.cs': 'x', 'Shop.Tests/Shop.Tests.csproj': uses('Shop'), 'Tax.Tests/Tax.Tests.csproj': uses('Tax') });
  const body = `if (args[0] === 'stryker') { const f = process.cwd() + '/' + after('--mutate').split('/').at(-1); fs.mkdirSync(after('--output') + '/reports', { recursive: true }); fs.writeFileSync(after('--output') + '/reports/mutation-report.json', JSON.stringify({ files: { [f]: { mutants: [{ status: 'Killed' }] } } })); }`;
  const out = withProgram(dir, 'dotnet', body, () => runMutation(dir, ['Shop/Price.cs', 'Tax/Rate.cs']));
  assert.equal(out.killed, 2, JSON.stringify(out.unknown));
  const runs = calls(dir).filter((c) => c.args[0] === 'stryker').map((c) => [c.cwd.split('/').at(-1), c.args[c.args.indexOf('--test-project') + 1].split('/').at(-1)]);
  assert.deepEqual(runs, [['Shop', 'Shop.Tests.csproj'], ['Tax', 'Tax.Tests.csproj']]);
});

/** What Gremlins 0.10.2 wrote of a real module, cut down. */
const GREMLINS = { schema_version: 1, go_module: 'example.com/shop', files: [{ file_name: 'price.go', mutations: [
  { type: 'ARITHMETIC_BASE', status: 'KILLED', original: '\t\treturn amount - amount/10', mutated: '\t\treturn amount - amount*10', line: 6, column: 25 },
  { type: 'CONDITIONALS_BOUNDARY', status: 'LIVED', original: '\tif amount > 100 {', mutated: '\tif amount >= 100 {', line: 5, column: 12 }] }] };
test('Gremlins: it gets the folders of the files and leaves the others out, in the module of each one', (t) => {
  const { dir } = repo(t);
  put(dir, { 'svc/go.mod': 'module x\n', 'svc/price/price.go': 'x', 'svc/price/other.go': 'x', 'svc/price/price_test.go': 'x', 'svc/price/deep/more.go': 'x', 'bin/go': '#!/bin/sh\n' });
  chmodSync(join(dir, 'bin/go'), 0o755);
  const out = withProgram(dir, 'gremlins', `fs.writeFileSync(after('--output'), ${JSON.stringify(JSON.stringify(GREMLINS))}); process.exit(10);`, () => runMutation(dir, ['svc/price/price.go']));
  assert.equal(out.score, 0.5);
  assert.deepEqual(out.survivors, [{ file: 'svc/price/price.go', line: 5, mutator: 'CONDITIONALS_BOUNDARY', replacement: 'if amount >= 100 {' }]);
  const [{ cwd, args }] = calls(dir);
  assert.match(cwd, /\/svc$/);
  assert.deepEqual(args.slice(0, 2), ['unleash', './price']);
  assert.deepEqual(args.filter((a, i) => args[i - 1] === '--exclude-files').sort(), ['^deep/more\\.go$', '^other\\.go$'], 'with one folder, Gremlins names the files from it');
  assert.deepEqual([['a/b', 'a/c'], ['a/b', 'a'], ['.', 'a'], ['a/b'], ['ab', 'ac']].map(commonFolder), ['a', 'a', '', 'a/b', '']);
});

test('Gremlins: tests that already fail leave no report, so nothing is known; a module with nothing to change is no error', (t) => {
  const { dir } = repo(t);
  put(dir, { 'go.mod': 'module x\n', 'price/price.go': 'x', 'bin/go': '#!/bin/sh\n' });
  chmodSync(join(dir, 'bin/go'), 0o755);
  const out = withProgram(dir, 'gremlins', "console.log('--- FAIL: TestTotal'); process.exit(1);", () => runMutation(dir, ['price/price.go']));
  assert.equal(out.score, null);
  assert.match(out.unknown[0].why, /FAIL: TestTotal/);
  assert.deepEqual(fromGremlins({ files: null }), { files: {} });
  assert.throws(() => fromGremlins({}), /no list of files/);
});

const pitOne = (status, file, cls, line, mutator, description) => `<mutation detected='${status === 'KILLED'}' status='${status}' numberOfTestsRun='2'><sourceFile>${file}</sourceFile><mutatedClass>${cls}</mutatedClass><mutatedMethod>total</mutatedMethod><lineNumber>${line}</lineNumber><mutator>org.pitest.mutationtest.engine.gregor.mutators.${mutator}</mutator><killingTest/><description>${description}</description></mutation>`;
/** What PIT 1.31.1 wrote of a real project, cut down. */
const PIT = (...list) => `<?xml version="1.0" encoding="UTF-8"?>\n<mutations partial="true">\n${list.join('\n')}\n</mutations>\n`;
const PRICE = 'package shop;\n\n// class NotThis\npublic class Price { static final String S = "class Nor"; record Line(int n) {} }\nclass Beside {}\n';
test('PIT: the classes of a file, in Java and in Kotlin, and never those of a comment or a text', () => {
  assert.deepEqual(classesOf('src/main/java/shop/Price.java', PRICE), { pkg: 'shop', classes: ['shop.Price', 'shop.Price$*', 'shop.Line', 'shop.Line$*', 'shop.Beside', 'shop.Beside$*'] });
  assert.deepEqual(classesOf('src/main/kotlin/fees.kt', 'package shop.fees\ndata class Fee(val n: Int)\nfun fee() = 1\n').classes, ['shop.fees.Fee', 'shop.fees.Fee$*', 'shop.fees.FeesKt', 'shop.fees.FeesKt$*']);
  assert.ok(classesOf('a.kt', '@file:JvmName("Money")\npackage a\n').classes.includes('a.Money'));
});

test('PIT: its report comes back with the files of the project, also when Kotlin leaves out the folders of the package', () => {
  const xml = PIT(pitOne('SURVIVED', 'Price.java', 'shop.Price', 5, 'ConditionalsBoundaryMutator', 'changed conditional boundary'), pitOne('KILLED', 'Price.java', 'shop.Price$Line', 6, 'returns.PrimitiveReturnsMutator', 'replaced return with 0 for shop/Price::&lt;init&gt;'), pitOne('NO_COVERAGE', 'fees.kt', 'shop.fees.FeesKt', 6, 'MathMutator', 'x'), pitOne('MEMORY_ERROR', 'fees.kt', 'shop.fees.FeesKt', 7, 'MathMutator', 'x'), pitOne('KILLED', 'Price.java', 'other.Price', 1, 'MathMutator', 'x'));
  const { files } = fromPit(xml, [{ file: 'src/main/java/shop/Price.java', pkg: 'shop' }, { file: 'src/main/kotlin/fees.kt', pkg: 'shop.fees' }]);
  assert.deepEqual(Object.keys(files), ['src/main/java/shop/Price.java', 'src/main/kotlin/fees.kt', 'other/Price.java']);
  assert.deepEqual(files['src/main/java/shop/Price.java'].mutants.map((m) => [m.status, m.location.start.line, m.mutatorName, m.replacement]), [['Survived', 5, 'ConditionalsBoundaryMutator', 'changed conditional boundary'], ['Killed', 6, 'PrimitiveReturnsMutator', 'replaced return with 0 for shop/Price::<init>']]);
  assert.deepEqual(files['src/main/kotlin/fees.kt'].mutants.map((m) => m.status), ['NoCoverage', 'Timeout']);
  assert.throws(() => fromPit('<html/>', []), /not the XML/);
});

test('PIT: what the compiler of Kotlin adds is not judged, and what a person wrote is', () => {
  const lines = ['package shop', 'data class Fee(val cents: Int) {', '  val double: Int get() = cents * 2', '  fun getLabel() = 1', '}'];
  const one = (method, line) => pitOne('NO_COVERAGE', 'Fee.kt', 'shop.Fee', line, 'MathMutator', 'x').replace('>total<', `>${method}<`);
  const { files } = fromPit(PIT(one('getCents', 2), one('component1', 2), one('getDouble', 3), one('getLabel', 4)), [{ file: 'Fee.kt', pkg: 'shop', lines }]);
  assert.deepEqual(files['Fee.kt'].mutants.map((m) => m.status), ['Ignored', 'Ignored', 'NoCoverage', 'NoCoverage']);
});

test('PIT with Maven: a module runs from the top with what it needs, looks for every test, and an old report is never read', (t) => {
  const { dir } = repo(t);
  const src = 'shop/src/main/java/shop/Price.java';
  put(dir, { 'pom.xml': '<project><modules><module>shop</module></modules><artifactId>pitest-maven</artifactId></project>', 'shop/pom.xml': '<project/>', [src]: PRICE, 'shop/src/test/java/shop/PriceTest.java': 'x', 'shop/target/pit-reports/mutations.xml': PIT(pitOne('KILLED', 'Price.java', 'shop.Price', 1, 'MathMutator', 'old')) });
  const write = `fs.mkdirSync('shop/target/pit-reports', { recursive: true }); fs.writeFileSync('shop/target/pit-reports/mutations.xml', ${JSON.stringify(PIT(pitOne('SURVIVED', 'Price.java', 'shop.Price', 5, 'MathMutator', 'x')))});`;
  const out = withProgram(dir, 'mvn', write, () => runMutation(dir, [src]));
  assert.deepEqual(out.survivors.map((s) => [s.file, s.line]), [[src, 5]]);
  const [{ cwd, args }] = calls(dir);
  assert.doesNotMatch(cwd, /shop$/);
  assert.deepEqual(args.slice(args.indexOf('-pl'), args.indexOf('-pl') + 3), ['-pl', 'shop', '-am']);
  assert.ok(args.includes('-DtargetTests=*'), 'without it PIT looks only for tests named as the classes, and says that nothing is noticed');
  const broken = withProgram(dir, 'mvn', "console.log('tests did not pass without mutation'); process.exit(1);", () => runMutation(dir, [src]));
  assert.equal(broken.score, null);
  assert.match(broken.unknown[0].why, /did not pass without mutation/);
  const none = withProgram(dir, 'mvn', "console.log('[INFO] Skipping project because:\\n[INFO]    - Project has either no tests or no production code.');", () => runMutation(dir, [src]));
  assert.match(none.unknown[0].why, /no tests in this module/);
});

test('PIT with Gradle: what to look at and where to write go as properties, and a build that does not read them is said', (t) => {
  const { dir } = repo(t);
  const src = 'app/src/main/java/shop/Price.java';
  put(dir, { 'settings.gradle.kts': '', 'app/build.gradle.kts': 'plugins { id("info.solidsoft.pitest") }', [src]: PRICE, 'app/src/test/java/shop/PriceTest.java': 'x' });
  const write = `const to = args.find((a) => a.startsWith('-PppMutationReport=')).split('=')[1]; fs.writeFileSync(to + '/mutations.xml', ${JSON.stringify(PIT(pitOne('KILLED', 'Price.java', 'shop.Price', 5, 'MathMutator', 'x')))});`;
  const out = withProgram(dir, 'gradle', write, () => runMutation(dir, [src]));
  assert.equal(out.score, 1);
  const [{ cwd, args }] = calls(dir);
  assert.match(cwd, /app$/);
  assert.equal(args[0], 'pitest');
  assert.ok(args.includes('-PppMutationClasses=shop.Price,shop.Price$*,shop.Line,shop.Line$*,shop.Beside,shop.Beside$*'));
  assert.match(withProgram(dir, 'gradle', '', () => runMutation(dir, [src])).unknown[0].why, /has to read ppMutationClasses/);
  const wrong = withProgram(dir, 'gradle', "console.log('Exception in thread \"main\" org.pitest.help.PitHelpError: 1 tests did not pass without mutation\\n* What went wrong:\\nIt failed.\\n* Try:\\n> a page of advice'); process.exit(1);", () => runMutation(dir, [src]));
  assert.match(wrong.unknown[0].why, /1 tests did not pass without mutation[\s\S]*It failed\.$/, 'the reason of PIT, and not the advice of Gradle');
});

test('C and C++ go through the command of the project, and the setup gives a script for it', () => {
  const mull = MUTATORS.find((m) => m.id === 'mull');
  assert.match(mull.ready(), /ppc ask mutation --command/);
  const { write, notes } = mull.setup();
  assert.match(write[0].content, /PP_MUTATION_FILES[\s\S]*PP_MUTATION_REPORT/);
  assert.match(notes.join('\n'), /bash scripts\/mutation\.sh/);
});

// ── Cosmic Ray, cargo-mutants, Infection, Muter ─────────────────
/** What Cosmic Ray 8.10 printed of a real project, cut down. */
const cosmic = (operator, line, outcome, diff, over = {}) => JSON.stringify([{ job_id: 'x', mutations: [{ module_path: 'price.py', operator_name: operator, occurrence: 0, start_pos: [line, 14], end_pos: [line, 15], operator_args: {}, definition_name: 'total' }] }, { worker_outcome: 'normal', output: '1 passed', test_outcome: outcome, diff: `--- mutation diff ---\n--- a/price.py\n+++ b/price.py\n@@ -1,5 +1,5 @@\n def total(amount):\n${diff}`, ...over }]);
const DUMP = [cosmic('core/ReplaceComparisonOperator_Gt_GtE', 2, 'survived', '-    if amount > 100:\n+    if amount >= 100:'), cosmic('core/NumberReplacer', 3, 'killed', '-  a\n+  b'), cosmic('core/NumberReplacer', 3, 'killed', '-  a\n+  b', { output: 'timeout' }), cosmic('core/NumberReplacer', 3, 'incompetent', '-  a\n+  b'), cosmic('core/NumberReplacer', 3, 'survived', '', { worker_outcome: 'exception' }), cosmic('core/NumberReplacer', 3, 'survived', '', { worker_outcome: 'skipped' })].join('\n');
test('Cosmic Ray: what it prints in the common format, and one that did not finish is not judged', () => {
  const { mutants } = fromCosmicRay(`${DUMP}\n`).files['price.py'];
  assert.deepEqual(mutants.map((m) => m.status), ['Survived', 'Killed', 'Timeout', 'CompileError', 'RuntimeError', 'Ignored']);
  assert.deepEqual([mutants[0].location.start.line, mutants[0].mutatorName, mutants[0].replacement], [2, 'ReplaceComparisonOperator_Gt_GtE', 'if amount >= 100:']);
});

test('Cosmic Ray: the configuration of the project goes with the files of the run in place of its own', () => {
  const own = '[cosmic-ray]\nmodule-path = [\n  "all",\n  "of-it",\n]\ntimeout = 60.0\ntest-command = "pytest"\n\n[cosmic-ray.distributor]\nname = "local"\n';
  assert.equal(configFor(own, ['a.py', 'b/c.py']), '[cosmic-ray]\nmodule-path = ["a.py","b/c.py"]\n\ntimeout = 60.0\ntest-command = "pytest"\n\n[cosmic-ray.distributor]\nname = "local"\n');
  assert.match(configFor('[cosmic-ray]\nmodule-path = "all"\n', ['a.py']), /^\[cosmic-ray\]\nmodule-path = \["a\.py"\]\n\s*$/);
  assert.throws(() => configFor('x = 1\n', ['a.py']), /no \[cosmic-ray\] part/);
});

test('Cosmic Ray: it looks at the tests first, uses the environment of the project and leaves no compiled code behind', (t) => {
  const { dir } = repo(t);
  const program = `#!${process.execPath}\nconst fs = require('fs');\nconst [step, config] = process.argv.slice(2);\nfs.appendFileSync(${JSON.stringify(join(dir, 'calls.jsonl'))}, JSON.stringify({ step, cwd: process.cwd(), env: [process.env.PYTHONDONTWRITEBYTECODE, process.env.PATH.split(':')[0]] }) + '\\n');\nif (step === 'baseline' && fs.existsSync('broken')) { console.log('1 failed'); process.exit(1); }\nif (step === 'dump') console.log(${JSON.stringify(DUMP)});\n`;
  put(dir, { 'api/pyproject.toml': '', 'api/cosmic-ray.toml': '[cosmic-ray]\n', 'api/price.py': 'x', 'api/.venv/bin/cosmic-ray': program });
  chmodSync(join(dir, 'api/.venv/bin/cosmic-ray'), 0o755);
  const out = runMutation(dir, ['api/price.py']);
  assert.deepEqual([out.killed, out.timeout, out.survived], [1, 1, 1], JSON.stringify(out.unknown));
  assert.deepEqual(calls(dir).map((c) => c.step), ['baseline', 'init', 'exec', 'dump']);
  assert.equal(calls(dir)[0].env[0], '1');
  assert.match(calls(dir)[0].env[1], /api\/\.venv\/bin$/);
  put(dir, { 'api/broken': '' });
  assert.match(runMutation(dir, ['api/price.py']).unknown[0].why, /already fail[\s\S]*1 failed/);
});

/** What cargo-mutants 27.1 wrote of a real project, cut down. */
const cargo = (summary, line, name, genre = 'BinaryOperator') => ({ scenario: { Mutant: { name: `src/lib.rs:${line}:15: ${name}`, package: 'shop', file: 'src/lib.rs', span: { start: { line, column: 15 }, end: { line, column: 16 } }, replacement: '>=', genre } }, summary });
test('cargo-mutants: its outcomes in the common format, and nothing when the tests already fail', () => {
  const { files } = fromCargo({ outcomes: [{ scenario: 'Baseline', summary: 'Success' }, cargo('MissedMutant', 4, 'replace > with >= in total'), cargo('CaughtMutant', 5, 'replace - with + in total'), cargo('Unviable', 5, 'x'), cargo('Timeout', 5, 'x'), cargo('Failure', 5, 'x')] });
  assert.deepEqual(files['src/lib.rs'].mutants.map((m) => m.status), ['Survived', 'Killed', 'CompileError', 'Timeout', 'RuntimeError']);
  assert.deepEqual([files['src/lib.rs'].mutants[0].replacement, files['src/lib.rs'].mutants[0].location.start.line], ['replace > with >= in total', 4]);
  assert.throws(() => fromCargo({ outcomes: [{ scenario: 'Baseline', summary: 'Failure' }] }), /already fail/);
});

test('cargo-mutants: the files of a workspace run from its top, and its report names them from there', (t) => {
  const { dir } = repo(t);
  put(dir, { 'rust/Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n', 'rust/crates/shop/Cargo.toml': '[package]\n', 'rust/crates/shop/src/lib.rs': 'x', 'bin/cargo-mutants': '' });
  const one = cargo('CaughtMutant', 5, 'x');
  one.scenario.Mutant.file = 'crates/shop/src/lib.rs';
  const body = `fs.mkdirSync(after('--output') + '/mutants.out'); fs.writeFileSync(after('--output') + '/mutants.out/outcomes.json', ${JSON.stringify(JSON.stringify({ outcomes: [{ scenario: 'Baseline', summary: 'Success' }, one] }))}); process.exit(2);`;
  const out = withProgram(dir, 'cargo', body, () => runMutation(dir, ['rust/crates/shop/src/lib.rs']));
  assert.equal(out.score, 1, JSON.stringify(out.unknown));
  assert.match(calls(dir)[0].cwd, /\/rust$/);
  assert.ok(calls(dir)[0].args.includes('crates/shop/src/lib.rs'));
});

/** What Infection 0.35 wrote of a real project, cut down. */
const infected = (line, before, after) => ({ id: 'x', mutator: { mutatorName: 'GreaterThan', originalSourceCode: `<?php\n${before}\n`, mutatedSourceCode: `<?php\n${after}\n`, originalFilePath: '/w/src/Price.php', originalStartLine: line } });
test('Infection: its lists in the common format, with the line that changes', () => {
  const { files } = fromInfection({ stats: {}, escaped: [infected(8, 'if ($amount > 100) {', 'if ($amount >= 100) {')], uncovered: [infected(9, 'a', 'b')], killed: [infected(9, 'a', 'b')], timeouted: [], ignored: [infected(9, 'a', 'b')] });
  assert.deepEqual(files['/w/src/Price.php'].mutants.map((m) => [m.status, m.location.start.line, m.replacement]), [['Survived', 8, 'if ($amount >= 100) {'], ['Killed', 9, 'b'], ['NoCoverage', 9, 'b'], ['Ignored', 9, 'b']]);
  assert.throws(() => fromInfection({}), /no stats/);
});

/** What Muter wrote of a real project, cut down. */
const mutered = (outcome, line, description) => ({ testSuiteOutcome: outcome, mutationSnapshot: { before: '>', after: '>=', description }, mutationPoint: { mutationOperatorId: 'ConditionalBoundaryReplacement', filePath: '/p/shop_mutated/Sources/Shop/Price.swift', position: { line, column: 15 } } });
test('Muter: its report names the files of its copy, and what it leaves beside the project is taken away', (t) => {
  const { dir } = repo(t);
  const file = 'app/Sources/Shop/Price.swift';
  put(dir, { 'app/muter.conf.yml': '', 'app/Package.swift': '', [file]: 'x', 'app_muter_logs/mine.log': 'kept' });
  const data = JSON.stringify({ fileReports: [{ fileName: 'Price.swift', appliedOperators: [mutered('passed', 2, 'changed > to >='), mutered('failed', 3, 'x'), mutered('buildError', 3, 'x')] }] });
  const out = withProgram(dir, 'muter', `fs.mkdirSync('../app_mutated'); fs.writeFileSync(after('--output'), ${JSON.stringify(data)});`, () => runMutation(dir, [file]));
  assert.deepEqual(out.survivors, [{ file, line: 2, mutator: 'ConditionalBoundaryReplacement', replacement: 'changed > to >=' }], JSON.stringify(out.unknown));
  assert.equal(out.killed, 1);
  assert.equal(existsSync(join(dir, 'app_mutated')), false);
  assert.ok(existsSync(join(dir, 'app_muter_logs/mine.log')), 'one that was there before is not touched');
});

test('Infection and Muter: named and not set up is said, with what is missing', (t) => {
  const { dir } = repo(t);
  put(dir, { 'composer.json': '{"require-dev":{"infection/infection":"*"}}', 'src/A.php': 'x', 'Package.swift': '', 'Sources/A.swift': 'x' });
  assert.match(withProgram(dir, 'php', '', () => runMutation(dir, ['src/A.php'])).unknown[0].why, /composer install/);
  assert.match(withProgram(dir, 'muter', '', () => runMutation(dir, ['Sources/A.swift'])).unknown[0].why, /muter\.conf\.yml/);
});

/** What mutant 0.17.1 kept of a real project, cut down. */
const session = (results, tests = ['rspec:0']) => ({ subject_results: [{ identification: 'Shop::Price.total:/w/lib/price.rb:3', expression_syntax: 'Shop::Price.total', source_path: '/w/lib/price.rb', tests, coverage_results: results.map(([mutation_type, over, mutation_diff = null]) => ({ mutation_result: { mutation_type, mutation_diff }, criteria_result: { test_result: false, timeout: false, process_abort: false, ...over } })) }] });
const RUBY = 'module Shop\n  class Price\n    def self.total(amount)\n      # a comment\n      return amount - (amount / 10) if amount > 100\n\n      amount\n    end\n';
const BOUNDARY = '@@ -1,6 +1,6 @@\n def self.total(amount)\n-  if amount > 100\n+  if amount > 101\n     return amount - (amount / 10)\n   end\n';
test('mutant: the line is the one of the file, and not of the method as it writes it again', () => {
  const { mutants } = fromMutant(session([['neutral', { test_result: true }], ['evil', {}, BOUNDARY], ['evil', { test_result: true }], ['evil', { timeout: true }]]), () => RUBY).files['/w/lib/price.rb'];
  assert.deepEqual(mutants.map((m) => m.status), ['Survived', 'Killed', 'Timeout']);
  assert.deepEqual([mutants[0].location.start.line, mutants[0].replacement], [5, 'if amount > 100 -> if amount > 101']);
  assert.equal(fromMutant(session([['evil', {}]], []), () => RUBY).files['/w/lib/price.rb'].mutants[0].status, 'NoCoverage');
});

test('mutant: when the tests fail with the code as it is, every fault looks noticed, so nothing is known', () => {
  assert.throws(() => fromMutant(session([['evil', { test_result: true }], ['neutral', { test_result: false }]])), /already fail/);
});

test('mutant: its price is said in the question and the setup, and which use is made of it is left to a person', (t) => {
  const { dir } = repo(t);
  put(dir, { Gemfile: "gem 'rspec'\n" });
  const tool = MUTATORS.find((m) => m.id === 'mutant');
  assert.match(tool.paid, /30 USD a month/);
  assert.match(tool.setup(dir, {}).write[0].content, /^usage: <.*ask the person/);
});

test('sliceProductionFiles: with a command of the project, code in any language counts', (t) => {
  const { dir, commit } = repo(t);
  const sha = commit('build', { 'src/a.scala': 'x\n', 'src/b.js': 'x\n', 'README.md': 'x\n' });
  assert.deepEqual(sliceProductionFiles(dir, [{ sha }]), ['src/b.js']);
  assert.deepEqual(sliceProductionFiles(dir, [{ sha }], [], [], { any: true }), ['src/a.scala', 'src/b.js']);
});
