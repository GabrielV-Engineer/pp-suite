// Muter, for Swift: https://github.com/muter-mutation-testing/muter. It works on a copy that it makes
// beside the project. Its JSON is its own; the common format is in no version released yet (2026-12-31).

import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findUp, foldersUp, onPath, readJson, run, tail } from './common.mjs';

const CONFIG = 'muter.conf.yml';
/** The first commit tried that builds on Linux: version 17 builds only on macOS. */
const ON_LINUX = 'c2125526f0560e35a26f64f118b378ecec387222';
const STATUS = { passed: 'Survived', failed: 'Killed', runtimeError: 'Killed', buildError: 'CompileError', noCoverage: 'NoCoverage', timeout: 'Timeout', ignored: 'Ignored' };

/** Its JSON in the common format. It names the files of its copy, so each one is found by its end. */
export function fromMuter(data, asked) {
  if (!Array.isArray(data?.fileReports)) throw new Error('its report has no list of files');
  const files = {};
  for (const { fileName, appliedOperators } of data.fileReports) {
    for (const { testSuiteOutcome, mutationSnapshot: change, mutationPoint: at } of appliedOperators) {
      const file = asked.find((f) => at.filePath?.endsWith(`/${f}`)) ?? at.filePath ?? fileName;
      (files[file] ??= { mutants: [] }).mutants.push({ status: STATUS[testSuiteOutcome] ?? testSuiteOutcome, mutatorName: at.mutationOperatorId, replacement: change?.description ?? '', location: { start: { line: at.position.line, column: at.position.column } } });
    }
  }
  return { files };
}

export default {
  id: 'muter',
  name: 'Muter',
  version: '17',
  licence: 'MIT',
  home: 'https://github.com/muter-mutation-testing/muter',
  languages: ['Swift'],
  extensions: ['.swift'],

  /** The package a file belongs to: where its configuration is, else its Package.swift. */
  place(root, file) {
    const up = foldersUp(file);
    return up.find((d) => existsSync(join(root, d, CONFIG))) ?? up.find((d) => existsSync(join(root, d, 'Package.swift'))) ?? '';
  },

  ready(dir) {
    if (!onPath('muter')) return 'Muter is not in this machine';
    return existsSync(join(dir, CONFIG)) ? null : `Muter has no ${CONFIG} here, which says how the tests run`;
  },

  run(dir, files, out) {
    const report = join(out, 'muter.json');
    const beside = ['_mutated', '_muter_logs'].map((end) => `${resolve(dir)}${end}`).filter((path) => !existsSync(path));
    const done = run(dir, 'muter', ['run', '--files-to-mutate', files.join(','), '--format', 'json', '--output', report, '--skip-update-check']);
    beside.forEach((path) => rmSync(path, { recursive: true, force: true })); // what it made beside the project, and only that
    const data = readJson(report);
    if (!data) throw new Error(`it produced no report (exit ${done.status}).\n${tail(done.text)}`);
    return fromMuter(data, files);
  },

  setup(dir) {
    const has = existsSync(join(dir, CONFIG));
    const swiftpm = Boolean(findUp(dir, 'Package.swift'));
    return {
      install: onPath('muter') ? [] : [onPath('brew') ? 'brew tap muter-mutation-testing/formulae && brew trust --formula muter-mutation-testing/formulae/muter && brew install muter-mutation-testing/formulae/muter' : `git clone https://github.com/muter-mutation-testing/muter.git "$HOME/.muter" && git -C "$HOME/.muter" checkout ${ON_LINUX} && swift build --package-path "$HOME/.muter" --product muter -j 2`],
      write: has ? [] : [{ path: CONFIG, content: swiftpm ? `executable: ${onPath('swift') ?? '/usr/bin/swift'}\narguments:\n- test\n` : 'executable: /usr/bin/xcodebuild\narguments:\n- -project\n- <the .xcodeproj>\n- -scheme\n- <the scheme>\n- -destination\n- <such as platform=iOS Simulator,name=iPhone 17>\n- test\n' }],
      notes: [...(onPath('brew') || onPath('muter') ? [] : ['version 17 builds only on macOS, so on Linux this takes a commit made after it', 'then add "$HOME/.muter/.build/debug" to the PATH']), 'its CI needs a machine with macOS when the tests do (xcodebuild): change "runs-on" in the workflow'],
    };
  },
};
