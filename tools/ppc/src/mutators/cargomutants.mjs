// cargo-mutants, for Rust: https://mutants.rs. It works on a copy of the project. Its JSON is its own, and it says that it may change.

import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { foldersUp, onPath, read, readJson, run, tail } from './common.mjs';

const STATUS = { CaughtMutant: 'Killed', MissedMutant: 'Survived', Timeout: 'Timeout', Unviable: 'CompileError', Failure: 'RuntimeError' };
const HOME = () => join(process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'bin');
const literal = (file) => file.replace(/[[\]{}*?]/g, '[$&]');

/** `outcomes.json` in the common format. */
export function fromCargo(data) {
  if (!Array.isArray(data?.outcomes)) throw new Error('its report has no list of outcomes');
  const files = {};
  for (const { scenario, summary } of data.outcomes) {
    if (scenario === 'Baseline') {
      if (summary !== 'Success') throw new Error('the tests already fail');
      continue;
    }
    const m = scenario.Mutant;
    (files[m.file] ??= { mutants: [] }).mutants.push({ status: STATUS[summary] ?? summary, mutatorName: m.genre, replacement: m.name.replace(/^\S+:\d+:\d+: /, ''), location: { start: m.span.start } });
  }
  return { files };
}

export default {
  id: 'cargo-mutants',
  name: 'cargo-mutants',
  version: '27.1.0',
  licence: 'MIT',
  home: 'https://mutants.rs',
  languages: ['Rust'],
  extensions: ['.rs'],

  /** The workspace a file belongs to, else its package: the report names the files from there. */
  place(root, file) {
    const up = foldersUp(file).filter((d) => existsSync(join(root, d, 'Cargo.toml')));
    return up.find((d) => /^\s*\[workspace\b/m.test(read(join(root, d, 'Cargo.toml')) ?? '')) ?? up[0] ?? '';
  },

  ready() {
    if (!onPath('cargo') && !existsSync(join(HOME(), 'cargo'))) return 'cargo-mutants needs Cargo, which is not in this machine';
    return onPath('cargo-mutants') || existsSync(join(HOME(), 'cargo-mutants')) ? null : 'cargo-mutants is not in this machine';
  },

  run(dir, files, out) {
    const done = run(dir, 'cargo', ['mutants', '--workspace', ...files.flatMap((f) => ['--file', literal(f)]), '--output', out, '--no-times', '--colors', 'never'], { env: { PATH: `${process.env.PATH ?? ''}${delimiter}${HOME()}` } });
    const data = readJson(join(out, 'mutants.out/outcomes.json'));
    // with nothing to change in those files it says so, and ends well
    if (!data && done.status === 0) return { files: {} };
    if (!data || data.outcomes?.[0]?.summary === 'Failure') throw new Error(`${data ? 'the tests already fail' : `it produced no report (exit ${done.status})`}.\n${tail(done.text)}`);
    return fromCargo(data);
  },

  ci() {
    return [`cargo install --locked cargo-mutants@${this.version}`];
  },
  setup(dir, { installed }) {
    return { install: installed ? [] : [`cargo install --locked cargo-mutants@${this.version}`], notes: ['each fault compiles the project again, so it takes a while in a large one: .cargo/mutants.toml can name a faster profile'] };
  },
};
