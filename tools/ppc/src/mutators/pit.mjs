// PIT, for Java and Kotlin: https://pitest.org. It works on the compiled classes and names those, so each file is found again by its package and
// its name. Maven gets its options by the command line. The plugin of Gradle takes none, so the configuration `setup` gives reads two
// properties: ppMutationClasses and ppMutationReport.

import { existsSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { findUp, foldersUp, onPath, read, run, tail } from './common.mjs';

const GRADLE = ['build.gradle.kts', 'build.gradle'];
const SETTINGS = ['settings.gradle.kts', 'settings.gradle'];
const buildOf = (dir) => ['pom.xml', ...GRADLE].find((f) => existsSync(join(dir, f)));
const STATUS = { KILLED: 'Killed', SURVIVED: 'Survived', TIMED_OUT: 'Timeout', NO_COVERAGE: 'NoCoverage', NON_VIABLE: 'CompileError', MEMORY_ERROR: 'Timeout', RUN_ERROR: 'RuntimeError', EQUIVALENT: 'Ignored', NOT_STARTED: 'Pending', STARTED: 'Pending' };
const ENTITY = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const plain = (text) => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITY[name] ?? all));
/** Comments and texts out, so a word in them is not read as code. */
const code = (text) => text.replace(/"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');

/** The classes a file is compiled to, as PIT names them, and its package: { pkg, classes }. */
export function classesOf(file, text) {
  const bare = code(text);
  const pkg = /^\s*package\s+([\w.`]+)/m.exec(bare)?.[1].replaceAll('`', '') ?? '';
  const names = new Set([...bare.matchAll(/\b(?:class|interface|enum|record|object)\s+([A-Za-z_]\w*)/g)].map((m) => m[1]).filter((n) => !['class', 'where'].includes(n)));
  const stem = basename(file, extname(file));
  if (extname(file) === '.kt') names.add(/@file:JvmName\("(\w+)"\)/.exec(text)?.[1] ?? `${stem[0].toUpperCase()}${stem.slice(1).replace(/\W/g, '_')}Kt`);
  else names.add(stem);
  return { pkg, classes: [...names].flatMap((n) => [`${pkg ? `${pkg}.` : ''}${n}`, `${pkg ? `${pkg}.` : ''}${n}$*`]) };
}

/** What the compiler of Kotlin adds to a class: the methods of a data class, and how a property is read and written. */
const ADDED = /^(component\d+|copy(\$default)?|hashCode|toString|equals|(get|set|is)[A-Z]\w*)$/;
/** Whether a method of a Kotlin file is one of those: its line in the source writes no function and no accessor. */
const isAdded = (source, method, line) => source?.file.endsWith('.kt') && source.lines !== undefined && ADDED.test(method) && !/\b(fun|get|set)\b/.test(source.lines[line - 1] ?? '');

/** `mutations.xml` in the common format. `sources` says which file has each package and name: [{ file, pkg, lines }]. */
export function fromPit(xml, sources) {
  if (!/<mutations\b/.test(xml ?? '')) throw new Error('its report is not the XML of PIT');
  const files = {};
  for (const [, attributes, body] of xml.matchAll(/<mutation\s([^>]*)>([\s\S]*?)<\/mutation>/g)) {
    const field = (name) => plain(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(body)?.[1] ?? '');
    const status = /status=['"](\w+)['"]/.exec(attributes)?.[1];
    const name = field('sourceFile');
    const pkg = field('mutatedClass').split('.').slice(0, -1).join('.');
    const line = Number(field('lineNumber'));
    const source = sources.find((s) => s.pkg === pkg && basename(s.file) === name);
    const file = source?.file ?? `${pkg.replaceAll('.', '/')}/${name}`;
    (files[file] ??= { mutants: [] }).mutants.push({ status: isAdded(source, field('mutatedMethod'), line) ? 'Ignored' : STATUS[status] ?? status, mutatorName: field('mutator').split('.').at(-1), replacement: field('description'), location: { start: { line } } });
  }
  return { files };
}

/** The build files that may set PIT up for a folder: its own and those above it, up to the top of the build. */
function builds(dir) {
  const out = [];
  for (let at = resolve(dir); buildOf(at) || SETTINGS.some((s) => existsSync(join(at, s))); at = dirname(at)) out.push(...['pom.xml', ...GRADLE].map((f) => read(join(at, f))).filter(Boolean));
  return out.join('\n');
}
/** The top of a Maven project of modules: the last folder above that has a pom.xml with modules. */
function mavenTop(dir) {
  let top = resolve(dir);
  for (let at = dirname(top); existsSync(join(at, 'pom.xml')); at = dirname(at)) if (/<module>/.test(read(join(at, 'pom.xml')))) top = at;
  return top;
}
const ANDROID = /pl\.droidsonroids\.pitest/;
const IS_ANDROID = /com\.android\.(application|library)|libs\.plugins\.android/;

export default {
  id: 'pit',
  name: 'PIT',
  version: '1.31.1',
  licence: 'Apache-2.0',
  home: 'https://pitest.org',
  languages: ['Java', 'Kotlin'],
  extensions: ['.java', '.kt'],

  /** The module a file belongs to. */
  place: (root, file) => foldersUp(file).find((d) => buildOf(join(root, d))) ?? '',

  ready(dir) {
    const build = buildOf(dir);
    if (!build) return 'PIT needs a pom.xml or a build.gradle, and there is none here';
    if (!/pitest/i.test(builds(dir))) return `PIT is not in ${build}`;
    if (build === 'pom.xml') return findUp(dir, 'mvnw') || onPath('mvn') ? null : 'PIT needs Maven, which is not in this machine';
    return findUp(dir, 'gradlew') || onPath('gradle') ? null : 'PIT needs Gradle, which is not in this machine';
  },

  run(dir, files, out) {
    const sources = files.map((file) => {
      const text = read(join(dir, file)) ?? '';
      return { file, lines: text.split('\n'), ...classesOf(file, text) };
    });
    const classes = [...new Set(sources.flatMap((s) => s.classes))].join(',');
    const read_ = (report, done) => {
      if (!existsSync(report)) {
        if (/has either no tests or/.test(done.text) || (existsSync(join(dir, 'src')) && !readdirSync(join(dir, 'src')).some((d) => /test/i.test(d)))) throw new Error('there are no tests in this module, and it looks only at those of the same one');
        const said = /^.*(?:PitHelpError|PitError): (.*)$/m.exec(done.text)?.[1] ?? '';
        const wrong = done.text.indexOf('* What went wrong'); // Gradle says why before a page of advice
        throw new Error(`it produced no report (exit ${done.status}).\n${said ? `${said}\n` : ''}${wrong < 0 ? tail(done.text.replace(/^(WARNING|\[INFO\]).*\n/gm, '')) : tail(done.text.slice(wrong).split('* Try:')[0])}`);
      }
      return fromPit(read(report), sources);
    };
    if (buildOf(dir) === 'pom.xml') {
      const top = mavenTop(dir);
      const report = join(dir, 'target/pit-reports/mutations.xml');
      rmSync(report, { force: true }); // never trust a report left by an earlier run
      const module = resolve(dir) === top ? [] : ['-pl', resolve(dir).slice(top.length + 1), '-am'];
      const args = ['-B', ...module, 'test-compile', 'org.pitest:pitest-maven:mutationCoverage', `-DtargetClasses=${classes}`, '-DtargetTests=*', '-DfailWhenNoMutations=false', '-DoutputFormats=XML', '-DtimestampedReports=false'];
      return read_(report, run(top, findUp(dir, 'mvnw') ?? 'mvn', args));
    }
    const task = `${SETTINGS.some((s) => existsSync(join(dir, s))) ? ':' : ''}${ANDROID.test(builds(dir)) ? 'pitestDebug' : 'pitest'}`;
    const args = [task, '--console=plain', `-PppMutationClasses=${classes}`, `-PppMutationReport=${out}`];
    const done = run(dir, findUp(dir, 'gradlew') ?? 'gradle', args);
    const report = [join(out, 'mutations.xml'), join(out, 'debug/mutations.xml')].find((f) => existsSync(f)) ?? join(out, 'mutations.xml');
    if (!existsSync(report) && done.status === 0) throw new Error('it ran and left no report where ppc asked: the "pitest" block of the build file has to read ppMutationClasses and ppMutationReport (ppc mutation --setup shows it)');
    return read_(report, done);
  },

  setup(dir, { files, installed }) {
    const build = buildOf(dir) ?? 'build.gradle.kts';
    const text = builds(dir);
    const old = /\bjunit:junit\b|<artifactId>junit<\/artifactId>|org\.testng/.test(text) && !/jupiter|useJUnitPlatform|starter-test/.test(text);
    const kotlin = files.some((f) => f.endsWith('.kt')) ? ['in Kotlin, what the compiler adds to data classes and properties is left out; it may still show a fault that is not in the source: read each one before you write a test for it'] : [];
    if (build === 'pom.xml') {
      const plugin = `<plugin>\n  <groupId>org.pitest</groupId>\n  <artifactId>pitest-maven</artifactId>\n  <version>${this.version}</version>\n${old ? '' : `  <dependencies>\n    <dependency>\n      <groupId>org.pitest</groupId>\n      <artifactId>pitest-junit5-plugin</artifactId>\n      <version>1.2.3</version>\n    </dependency>\n  </dependencies>\n`}</plugin>`;
      return { add: installed ? [] : [{ path: 'pom.xml', where: 'in <build><plugins>', content: plugin }], notes: [...(installed ? [] : ['in a project of modules, put it in the pom.xml of the parent']), 'leave targetClasses, targetTests, outputFormats and reportsDirectory out of the pom.xml: there they win over what ppc asks for', ...kotlin] };
    }
    const kts = build.endsWith('.kts');
    const android = IS_ANDROID.test(text);
    const [id, version] = android ? ['pl.droidsonroids.pitest', '0.3.0'] : ['info.solidsoft.pitest', '1.19.0'];
    const s = (x) => (kts ? `"${x}"` : `'${x}'`);
    const list = (...x) => (kts ? `listOf(${x.map(s).join(', ')})` : `[${x.map(s).join(', ')}]`);
    const block = [
      'pitest {',
      `    pitestVersion.set(${s(this.version)})`,
      ...(old ? [] : [`    junit5PluginVersion.set(${s('1.2.3')})`]),
      `    outputFormats.set(${list('XML')})`,
      '    timestampedReports.set(false)',
      `    targetTests.set(${list('*')})`,
      `    threads.set(Math.max(1, Runtime.${kts ? 'getRuntime().availableProcessors() / 2' : 'runtime.availableProcessors().intdiv(2)'}))`,
      kts ? '    (findProperty("ppMutationClasses") as String?)?.let { targetClasses.set(it.split(",")) }' : "    if (project.hasProperty('ppMutationClasses')) targetClasses.set(project.property('ppMutationClasses').split(',').toList())",
      kts ? '    (findProperty("ppMutationReport") as String?)?.let { reportDir.set(file(it)) }' : "    if (project.hasProperty('ppMutationReport')) reportDir.set(file(project.property('ppMutationReport')))",
      '}',
    ].join('\n');
    return {
      add: installed ? [] : [{ path: build, where: 'in plugins { }', content: kts ? `id("${id}") version "${version}"` : `id '${id}' version '${version}'` }, { path: build, where: 'at the end', content: block }],
      notes: [...(installed ? ['its "pitest" block has to read ppMutationClasses and ppMutationReport; if it does not, that is what the check will say'] : ['in a build of modules, each one with code needs it']), ...(android ? ['Android was read and not tried here; with flavours, register the command of yours: ppc ask mutation --command "<command>"'] : []), ...kotlin],
    };
  },
};
