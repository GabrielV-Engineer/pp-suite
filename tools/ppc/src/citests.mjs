// The project's tests in its CI: the command a person recorded (`ppc ask test`), in a workflow of its own. The one that runs `ppc` is written
// once and never again, so a project that has it would not get the tests there.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readPace } from './pace.mjs';
import { installFromLocks } from './parallel.mjs';
import { checkoutOf } from './checkout.mjs';

const WORKFLOWS = '.github/workflows';
/** What a GitHub runner does not bring, by the command that installs the dependencies. */
export const TOOLS = [[/\buv\b/, 'pipx install uv'], [/\bpoetry\b/, 'pipx install poetry'], [/\b(pnpm|yarn)\b/, 'corepack enable'], [/\bbun\b/, 'npm install --global bun']];
const RUNS_TESTS = /\b(tests?|pytest|vitest|jest|rspec|phpunit)\b/i;
const withoutComments = (text) => text.replace(/^\s*#.*$/gm, '');
const nameOf = (folder) => `pp${folder ? `-${folder.replace(/[^\w-]+/g, '-')}` : ''}-tests`;

/** The workflow. `install` may be null. Each command goes as a JSON text, which YAML reads whatever it holds. */
export function testsWorkflow({ install, test, node, folder = '' }) {
  const name = nameOf(folder);
  const tools = TOOLS.filter(([needs]) => needs.test(`${install ?? ''} ${test}`)).map(([, command]) => command);
  return `name: ${name}

# Written by ppc init (pp-suite): the project's own tests, with the command recorded by ppc ask test. It is the project's file now: edit it
# freely (a database, another version of a language), ppc init never overwrites it.
on:
  push:
  pull_request:

permissions:
  contents: read
${folder ? `\ndefaults:\n  run:\n    working-directory: ${JSON.stringify(folder)}\n` : ''}
jobs:
  ${name}:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: ${node}
${[...tools, install, test].filter(Boolean).map((command) => `      - run: ${JSON.stringify(command)}\n`).join('')}`;
}

/**
 * Whether the CI of a project runs its tests: null when there is nothing to say (no command recorded, or no such host), else
 * { state: 'there' | 'missing' | 'by-hand' }. A workflow of the project that runs tests in its own words is enough.
 */
export function testsInCi(root, host) {
  const { test, install: chosen } = readPace(root);
  if (!test || !['github', 'gitlab'].includes(host)) return null;
  const { top, inside: folder } = checkoutOf(root) ?? { top: root, inside: '' };
  const install = chosen === false ? null : chosen ?? installFromLocks(root);
  const command = [install, test].filter(Boolean).join(' && ');
  if (host === 'gitlab') {
    const file = join(top, '.gitlab-ci.yml');
    if (existsSync(file) && RUNS_TESTS.test(withoutComments(readFileSync(file, 'utf8')))) return { state: 'there', path: '.gitlab-ci.yml' };
    return { state: 'by-hand', path: '.gitlab-ci.yml', fix: `add a job to .gitlab-ci.yml, with the image your language needs, that runs: ${folder ? `cd ${folder} && ` : ''}${command}` };
  }
  const path = `${WORKFLOWS}/${nameOf(folder)}.yml`;
  const dir = join(top, WORKFLOWS);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)) : [];
  const there = files.find((f) => RUNS_TESTS.test(withoutComments(readFileSync(join(dir, f), 'utf8'))));
  return there ? { state: 'there', path: `${WORKFLOWS}/${there}` } : { state: 'missing', path, target: join(top, path), folder, install, test };
}
