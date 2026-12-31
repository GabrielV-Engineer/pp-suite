// Stryker.NET, for C#: https://stryker-mutator.io. Its report is the common format (mutation-testing-elements).

import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism, homedir } from 'node:os';
import { join } from 'node:path';
import { foldersUp, onPath, read, readJson, run, tail } from './common.mjs';

const CONFIG = 'stryker-config.json';
const inside = (dir, pattern) => (existsSync(dir) ? readdirSync(dir).filter((f) => pattern.test(f)) : []);
const solution = (dir) => inside(dir, /\.slnx?$/)[0];
const manifests = (dir) => ['.config/dotnet-tools.json', 'dotnet-tools.json'].map((f) => join(dir, f));
/** Whether a folder, or one above it, lists Stryker.NET among the tools of the project. */
function listed(dir) {
  for (let at = dir; ; at = join(at, '..')) {
    if (manifests(at).some((f) => readJson(f)?.tools?.['dotnet-stryker'])) return true;
    if (at === join(at, '..')) return false;
  }
}

/** What a project of tests has in its .csproj. */
const TESTS = /Microsoft\.NET\.Test\.Sdk|<IsTestProject>\s*true|MSTest\.Sdk|xunit\.v3|TUnit/i;
/** The projects under a folder: [{ file, text, tests }]. */
const projectsIn = (dir) => readdirSync(dir, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.csproj') && !/(^|\/)(bin|obj|node_modules)\//.test(f)).map((file) => ({ file, text: read(join(dir, file)) ?? '' })).map((p) => ({ ...p, tests: TESTS.test(p.text) }));

export default {
  id: 'strykernet',
  name: 'Stryker.NET',
  version: '5.2.0',
  licence: 'Apache-2.0',
  home: 'https://stryker-mutator.io',
  languages: ['C#'],
  extensions: ['.cs'],

  /** Where its configuration is, else where the solution is: from there it finds the tests of the code. */
  place(root, file) {
    const up = foldersUp(file);
    return up.find((d) => existsSync(join(root, d, CONFIG))) ?? up.find((d) => solution(join(root, d))) ?? '';
  },

  /** The usual folder of tests is Shop.Tests/, which the names pp-suite knows do not cover. */
  isTest(root, file) {
    const home = foldersUp(file).find((d) => inside(join(root, d), /\.csproj$/).length);
    return home !== undefined && TESTS.test(read(join(root, home, inside(join(root, home), /\.csproj$/)[0])) ?? '');
  },

  ready(dir) {
    if (!onPath('dotnet')) return 'Stryker.NET needs .NET, which is not in this machine';
    return listed(dir) || existsSync(join(homedir(), '.dotnet/tools/dotnet-stryker')) ? null : 'Stryker.NET (dotnet-stryker) is not in this project';
  },

  run(dir, files, out) {
    if (listed(dir)) run(dir, 'dotnet', ['tool', 'restore']);
    const mine = read(join(dir, CONFIG)) ?? '';
    const half = /"concurrency"/.test(mine) ? [] : ['--concurrency', String(Math.max(1, Math.floor(availableParallelism() / 2)))];
    const one = (cwd, own, to, more = []) => {
      // with a few tests that already fail it would go on, and what it says would be worth nothing
      const done = run(cwd, 'dotnet', ['stryker', ...more, ...own.flatMap((f) => ['--mutate', `**/${f}`]), '--reporter', 'json', '--output', to, '--break-on-initial-test-failure', ...half]);
      const data = readJson(join(to, 'reports/mutation-report.json'));
      if (!data) throw new Error(`it produced no report (exit ${done.status}).\n${tail(done.text.slice(done.text.indexOf('Version:')))}`);
      return data;
    };
    if (mine || solution(dir)) return one(dir, files, out);
    // no solution: from the folder of each project of code, with the projects of tests that use it
    const projects = projectsIn(dir);
    const groups = new Map();
    for (const file of files) {
      const home = foldersUp(file).find((d) => inside(join(dir, d), /\.csproj$/).length);
      if (home === undefined) throw new Error(`${file} is in no project (.csproj)`);
      groups.set(home, [...(groups.get(home) ?? []), file]);
    }
    const all = { files: {} };
    [...groups].forEach(([home, own], i) => {
      const name = inside(join(dir, home), /\.csproj$/)[0];
      const tests = projects.filter((p) => p.tests && p.text.replaceAll('\\', '/').includes(`/${name}"`));
      if (!tests.length) throw new Error(`no project of tests uses ${name}`);
      Object.assign(all.files, one(join(dir, home), own, join(out, String(i)), tests.flatMap((p) => ['--test-project', join(dir, p.file)])).files);
    });
    return all;
  },

  setup(dir, { installed }) {
    return {
      install: installed ? [] : [...(manifests(dir).some((f) => existsSync(f)) ? [] : ['dotnet new tool-manifest']), `dotnet tool install dotnet-stryker --version ${this.version}`],
      ignore: ['StrykerOutput/'],
    };
  },
};
