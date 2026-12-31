import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MUTATORS, measureFiles } from '../src/mutators/index.mjs';
import { commonFolder, fromGremlins } from '../src/mutators/gremlins.mjs';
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

test('sliceProductionFiles: with a command of the project, code in any language counts', (t) => {
  const { dir, commit } = repo(t);
  const sha = commit('build', { 'src/a.scala': 'x\n', 'src/b.js': 'x\n', 'README.md': 'x\n' });
  assert.deepEqual(sliceProductionFiles(dir, [{ sha }]), ['src/b.js']);
  assert.deepEqual(sliceProductionFiles(dir, [{ sha }], [], [], { any: true }), ['src/a.scala', 'src/b.js']);
});
