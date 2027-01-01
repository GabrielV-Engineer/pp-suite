// mutant, for Ruby: https://github.com/mbj/mutant. It changes the code in memory. It is free for open source only, so which of the two uses a
// project makes of it is a person's to say: `ppc` never writes it.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { foldersUp, onPath, read, run, tail } from './common.mjs';

const VERSION = '0.17.1';
const CONFIGS = ['.mutant.yml', 'config/mutant.yml', 'mutant.yml'];
const RESULTS = '.mutant/results';
const results = (dir) => (existsSync(join(dir, RESULTS)) ? readdirSync(join(dir, RESULTS)) : []);
const literal = (file) => file.replace(/[[\]{}*?\\]/g, '\\$&');

/** The line of the file a change is in. mutant writes the method again in its own way before it changes it, so its line numbers do not count. */
function lineOf(source, first, old) {
  if (!old) return first;
  const at = source.split('\n').findIndex((line, i) => i >= first - 1 && line.includes(old));
  return at < 0 ? first : at + 1;
}

/** One session of `.mutant/results`, in the common format. `source` gives the text of a file. */
export function fromMutant(data, source = () => '') {
  if (!Array.isArray(data?.subject_results)) throw new Error('its report has no list of subjects');
  const files = {};
  for (const s of data.subject_results) {
    const first = Number(/:(\d+)$/.exec(s.identification)?.[1] ?? 1);
    const text = source(s.source_path) ?? '';
    const { mutants } = (files[s.source_path] ??= { mutants: [] });
    for (const { mutation_result: m, criteria_result: by } of s.coverage_results) {
      if (m.mutation_type !== 'evil') {
        // the same code, put back: here "test_result" says that the tests pass, as they have to
        if (!by.test_result) throw new Error(`the tests already fail, with ${s.expression_syntax} as it is`);
        continue;
      }
      const lines = (m.mutation_diff ?? '').split('\n').filter((l) => !l.startsWith('@@'));
      const [old, now] = ['-', '+'].map((sign) => lines.find((l) => l.startsWith(sign))?.slice(1).trim());
      const status = by.timeout ? 'Timeout' : by.test_result || by.process_abort ? 'Killed' : s.tests.length ? 'Survived' : 'NoCoverage';
      mutants.push({ status, mutatorName: s.expression_syntax, replacement: `${old ?? 'nothing'} -> ${now ?? 'nothing'}`, location: { start: { line: lineOf(text, first, old) } } });
    }
  }
  return { files };
}

export default {
  id: 'mutant',
  name: 'mutant',
  version: VERSION,
  licence: 'its own licence, free for open source only',
  home: 'https://github.com/mbj/mutant',
  paid: 'for commercial use it costs 30 USD a month or 250 a year for each developer (read on 2026-12-31)',
  languages: ['Ruby'],
  extensions: ['.rb'],

  /** The bundle a file belongs to. */
  place: (root, file) => foldersUp(file).find((d) => existsSync(join(root, d, 'Gemfile'))) ?? '',

  ready(dir) {
    if (!onPath('bundle')) return 'mutant needs Ruby and Bundler, which are not in this machine';
    if (!/^\s+mutant \(/m.test(read(join(dir, 'Gemfile.lock')) ?? '')) return 'mutant is not in this project';
    return CONFIGS.some((c) => existsSync(join(dir, c))) ? null : 'mutant has no .mutant.yml here, which says how the code loads and which use the project makes of it';
  },

  run(dir, files) {
    const before = new Set(results(dir));
    const done = run(dir, 'bundle', ['exec', 'mutant', 'run', ...files.map((f) => `source:${literal(f)}`)]);
    const session = results(dir).filter((f) => !before.has(f)).sort().at(-1);
    if (!session) throw new Error(`it produced no report (exit ${done.status}).\n${tail(done.text)}`);
    const bytes = readFileSync(join(dir, RESULTS, session));
    return fromMutant(JSON.parse(session.endsWith('.gz') ? gunzipSync(bytes) : bytes), read);
  },

  setup(dir, { installed }) {
    const gems = read(join(dir, 'Gemfile.lock')) ?? read(join(dir, 'Gemfile')) ?? '';
    const tests = /rspec/.test(gems) ? 'rspec' : /test-unit/.test(gems) && !/minitest/.test(gems) ? 'test-unit' : 'minitest';
    const rails = /\brails\b/.test(gems);
    return {
      install: installed || /^\s+mutant \(/m.test(gems) ? [] : [`bundle add mutant mutant-${tests} --version ${VERSION} --group development --skip-install && bundle install`],
      write: CONFIGS.some((c) => existsSync(join(dir, c))) ? [] : [{ path: '.mutant.yml', content: `usage: <opensource or commercial: ask the person>\nintegration:\n  name: ${tests}\nincludes:\n- lib\nrequires:\n- ${rails ? './config/environment' : '<the file of lib/ that loads the code>'}\n${rails ? 'environment_variables:\n  RAILS_ENV: test\n' : ''}` }],
      ignore: ['.mutant/'],
      notes: [`it runs the tests that name the class they are of (${tests === 'rspec' ? '"describe Shop::Price"' : '"cover Shop::Price"'}); the others are found with SimpleCov: https://github.com/mbj/mutant/blob/main/docs/test-selection.md`],
    };
  },
};
