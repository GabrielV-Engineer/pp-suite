// Stryker, for JavaScript and TypeScript: https://stryker-mutator.io. Its report is the common format (mutation-testing-elements).

import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { findUp, foldersUp, onBazel, readJson, run, tail } from './common.mjs';

const CONFIGS = ['stryker.config', 'stryker.conf', '.stryker.config', '.stryker.conf'].flatMap((n) => ['json', 'js', 'mjs', 'cjs'].map((e) => `${n}.${e}`));
/** Where Stryker writes its JSON report unless the project says another thing. */
const REPORT = 'reports/mutation/mutation.json';
/** How each package manager adds one for development, by its lock file. */
const ADD = { 'package-lock.json': 'npm install --save-dev', 'pnpm-lock.yaml': 'pnpm add --save-dev', 'yarn.lock': 'yarn add --dev', 'bun.lock': 'bun add --dev', 'bun.lockb': 'bun add --dev' };
/** The test runners Stryker has a plugin for, which run only the tests that reach each fault. */
const RUNNERS = ['vitest', 'jest', 'mocha'];
const names = (dir) => {
  const { dependencies, devDependencies } = readJson(join(dir, 'package.json')) ?? {};
  return { ...dependencies, ...devDependencies };
};
const configured = (dir) => CONFIGS.some((c) => existsSync(join(dir, c)));

/** Stryker reads `--mutate` as patterns, and `[id]` or `(group)` is the name of a folder in Next.js: each special letter goes as a class of one. */
const literal = (file) => file.replace(/[[\]{}()*?]/g, '[$&]');

export default {
  id: 'stryker',
  name: 'Stryker',
  version: '10.3.0',
  licence: 'Apache-2.0',
  home: 'https://stryker-mutator.io',
  languages: ['JavaScript', 'TypeScript'],
  extensions: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'],

  /** The package a file belongs to: the nearest folder with a configuration of Stryker, else the nearest that names it, else the project. */
  place(root, file) {
    const up = foldersUp(file);
    return up.find((d) => configured(join(root, d))) ?? up.find((d) => '@stryker-mutator/core' in names(join(root, d))) ?? '';
  },

  ready(dir) {
    if (findUp(dir, 'node_modules/@stryker-mutator/core')) return null;
    return '@stryker-mutator/core' in names(dir) ? 'Stryker is in package.json and is not installed here: install the dependencies of the project' : 'Stryker (@stryker-mutator/core) is not in this project';
  },

  run(dir, files) {
    const report = join(dir, readJson(join(dir, CONFIGS.find((c) => c.endsWith('.json') && existsSync(join(dir, c))) ?? 'none'))?.jsonReporter?.fileName ?? REPORT);
    rmSync(report, { force: true }); // never trust a report left by an earlier run
    const bin = findUp(dir, 'node_modules/.bin/stryker');
    const args = ['run', '--mutate', files.map(literal).join(','), '--reporters', 'json'];
    const done = bin ? run(dir, bin, args) : run(dir, 'npx', ['--no-install', 'stryker', ...args]);
    if (!existsSync(report)) throw new Error(`it produced no report (exit ${done.status}).\n${tail(done.text)}`);
    return readJson(report);
  },

  setup(dir, { root, place, installed }) {
    const lock = Object.keys(ADD).find((f) => findUp(dir, f)) ?? 'package-lock.json';
    const has = { ...names(root), ...names(dir) };
    const bazel = onBazel(dir);
    const runner = bazel ? undefined : RUNNERS.find((r) => r in has);
    const packages = ['@stryker-mutator/core', ...(runner ? [`@stryker-mutator/${runner}-runner`] : [])];
    const script = readJson(join(dir, 'package.json'))?.scripts?.test;
    const config = {
      testRunner: runner ?? 'command',
      ...(runner ? { plugins: [`@stryker-mutator/${runner}-runner`] } : { commandRunner: { command: bazel ? 'bazel test --test_env=__STRYKER_ACTIVE_MUTANT__ <the targets that test this code>' : script ? 'npm test' : '<the command that runs the tests>' }, coverageAnalysis: 'off' }),
      reporters: ['json'],
      tempDirName: '.stryker-tmp',
      // a copy of the project breaks on the links Bazel leaves in it, and Bazel runs one build at a time
      ...(bazel ? { inPlace: true, concurrency: 1 } : { concurrency: '50%' }),
    };
    return {
      install: installed ? [] : [`${ADD[lock]} ${packages.map((p) => `${p}@${this.version}`).join(' ')}`],
      write: configured(dir) ? [] : [{ path: 'stryker.config.json', content: `${JSON.stringify(config, null, 2)}\n` }],
      ignore: ['.stryker-tmp/', 'reports/mutation/'],
      notes: [
        ...(configured(dir) ? ['Stryker has a configuration here already: keep it'] : []),
        ...(runner ? [] : ['with "command" every fault runs all the tests; if only some of them reach this code, a command that runs just those is faster']),
        ...(bazel ? ['keep --test_env in the command: Stryker says with that variable which fault is on, and without it Bazel gives every fault the same result, kept from the first'] : []),
        'if the tests run compiled code and not the source, add the build to the configuration: "buildCommand": "<the command>"',
        ...(place ? [] : ['in a repository of packages, a stryker.config.json in a package makes its files run there']),
      ],
    };
  },
};
