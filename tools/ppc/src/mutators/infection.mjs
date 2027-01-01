// Infection, for PHP: https://infection.github.io. It works in its own folder and keeps the files of the project as they are.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { foldersUp, onPath, read, readJson, run, tail } from './common.mjs';

const CONFIGS = ['infection.json5', 'infection.json', 'infection.json5.dist', 'infection.json.dist'];
const STATUS = { escaped: 'Survived', timeouted: 'Timeout', killed: 'Killed', killedByStaticAnalysis: 'Killed', errored: 'RuntimeError', syntaxErrors: 'CompileError', uncovered: 'NoCoverage', ignored: 'Ignored' };
const composer = (dir) => {
  const { require: own, 'require-dev': dev } = readJson(join(dir, 'composer.json')) ?? {};
  return { ...own, ...dev };
};

/** The first line a change writes in another way. */
function firstChange(before = '', after = '') {
  const old = before.split('\n');
  return after.split('\n').find((line, i) => line !== old[i])?.trim() ?? '';
}

/** What `--logger-json` writes, in the common format. */
export function fromInfection(data) {
  if (!data?.stats) throw new Error('its report has no stats');
  const files = {};
  for (const [key, status] of Object.entries(STATUS)) {
    for (const { mutator: m } of data[key] ?? []) (files[m.originalFilePath] ??= { mutants: [] }).mutants.push({ status, mutatorName: m.mutatorName, replacement: firstChange(m.originalSourceCode, m.mutatedSourceCode), location: { start: { line: m.originalStartLine } } });
  }
  return { files };
}

export default {
  id: 'infection',
  name: 'Infection',
  version: '0.35.16',
  licence: 'BSD-3-Clause',
  home: 'https://infection.github.io',
  languages: ['PHP'],
  extensions: ['.php'],

  /** The package a file belongs to. */
  place: (root, file) => foldersUp(file).find((d) => existsSync(join(root, d, 'composer.json'))) ?? '',

  ready(dir) {
    if (!onPath('php')) return 'Infection needs PHP, which is not in this machine';
    if (!existsSync(join(dir, 'vendor/bin/infection'))) return 'infection/infection' in composer(dir) ? 'Infection is in composer.json and is not installed here: composer install' : 'Infection is not in this project';
    return CONFIGS.some((c) => existsSync(join(dir, c))) ? null : 'Infection has no infection.json5 here, which says where the code is';
  },

  run(dir, files, out) {
    const report = join(out, 'infection.json');
    const done = run(dir, 'php', ['vendor/bin/infection', 'run', '--with-uncovered', '--no-interaction', '--no-progress', '--no-ansi', `--logger-json=${report}`, '--min-msi=0', '--min-covered-msi=0', '--', ...files]);
    const data = readJson(report);
    if (!data) throw new Error(`it produced no report (exit ${done.status}).\n${tail(done.text)}`);
    return fromInfection(data);
  },

  setup(dir, { place, files, installed }) {
    const has = CONFIGS.some((c) => existsSync(join(dir, c)));
    const there = existsSync(join(dir, 'vendor/bin/infection'));
    const folders = [...new Set(files.map((f) => (place ? f.slice(place.length + 1) : f)).map((f) => (f.includes('/') ? f.split('/')[0] : '.')))];
    const pest = 'pestphp/pest' in composer(dir);
    return {
      install: installed || there ? [] : ['composer config allow-plugins.infection/extension-installer true', `composer require --dev infection/infection:${this.version}`],
      write: has ? [] : [{ path: 'infection.json5', content: `${JSON.stringify({ source: { directories: folders }, testFramework: pest ? 'pest' : 'phpunit', threads: 'max' }, null, 2)}\n` }],
      notes: ['PHP needs an extension that says which lines each test runs: pcov or Xdebug', ...(read(join(dir, 'phpunit.xml')) || read(join(dir, 'phpunit.xml.dist')) || pest ? [] : ['it needs a phpunit.xml that says where the tests are'])],
    };
  },
};
