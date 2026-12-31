// Gremlins, for Go: https://gremlins.dev. It takes folders and not files, so the other files of those folders are left out by name.

import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, posix } from 'node:path';
import { foldersUp, onPath, readJson, run, tail } from './common.mjs';

const PACKAGE = 'github.com/go-gremlins/gremlins/cmd/gremlins';
const STATUS = { KILLED: 'Killed', LIVED: 'Survived', 'NOT COVERED': 'NoCoverage', 'TIMED OUT': 'Timeout', 'RUN TIMED OUT': 'Timeout', 'NOT VIABLE': 'CompileError', ERRORED: 'RuntimeError', FLAKY: 'RuntimeError', SKIPPED: 'Ignored', RUNNABLE: 'Pending' };

/** The deepest folder that holds them all: Gremlins names the files, and reads what to leave out, from there. */
export function commonFolder(folders) {
  const [first, ...rest] = folders.map((d) => (d === '.' ? [] : d.split('/')));
  let n = 0;
  while (n < first.length && rest.every((r) => r[n] === first[n])) n++;
  return first.slice(0, n).join('/');
}

/** Its report in the common format, with the files named from the module. */
export function fromGremlins(data, base = '') {
  if (!Array.isArray(data?.files) && data?.files !== null) throw new Error('its report has no list of files');
  return { files: Object.fromEntries((data.files ?? []).map(({ file_name, mutations }) => [posix.join(base, file_name), { mutants: (mutations ?? []).map((m) => ({ status: STATUS[m.status] ?? m.status, mutatorName: m.type, replacement: m.mutated?.trim() ?? '', location: { start: { line: m.line, column: m.column } } })) }])) };
}

/** Where `go install` leaves a program, which is often not in the PATH. */
const program = () => onPath('gremlins') ?? [process.env.GOBIN, ...(process.env.GOPATH ?? '').split(':').filter(Boolean).map((p) => join(p, 'bin')), join(homedir(), 'go/bin')].filter(Boolean).map((d) => join(d, 'gremlins')).find((f) => existsSync(f)) ?? null;
const literal = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

export default {
  id: 'gremlins',
  name: 'Gremlins',
  version: '0.10.2',
  licence: 'Apache-2.0',
  home: 'https://gremlins.dev',
  languages: ['Go'],
  extensions: ['.go'],

  /** The module a file belongs to. */
  place: (root, file) => foldersUp(file).find((d) => existsSync(join(root, d, 'go.mod'))) ?? '',

  ready(dir) {
    if (!onPath('go')) return 'Gremlins needs Go, which is not in this machine';
    return program() ? null : 'Gremlins is not in this machine';
  },

  run(dir, files, out) {
    const folders = [...new Set(files.map((f) => posix.dirname(f)))];
    const base = commonFolder(folders);
    const others = folders.flatMap((d) => readdirSync(join(dir, d), { recursive: true }).map((f) => posix.join(d, f.replaceAll('\\', '/')))).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go') && !files.includes(f));
    const report = join(out, 'gremlins.json');
    const args = ['unleash', ...folders.map((d) => (d === '.' ? '.' : `./${d}`)), ...[...new Set(others)].flatMap((f) => ['--exclude-files', `^${literal(posix.relative(base, f))}$`]), '--output', report];
    const done = run(dir, program(), args);
    const data = readJson(report);
    if (!data) throw new Error(`it produced no report (exit ${done.status}).\n${tail(done.text)}`);
    return fromGremlins(data, base);
  },

  ci() {
    return [`go install ${PACKAGE}@v${this.version}`];
  },
  setup(dir, { installed }) {
    return {
      install: installed ? [] : [`go install ${PACKAGE}@v${this.version}`],
      notes: ['it is built with Go 1.27 or newer, which Go downloads by itself unless the variable GOTOOLCHAIN is "local"', 'the tests of the same package are the ones that count; a .gremlins.yaml with "unleash: { cross-package: true }" adds those of the packages that use it'],
    };
  },
};
