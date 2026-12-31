// Mutation testing in the CI (docs/mutation-testing.md, "In the CI"): it repeats, on a clean machine, the measure of the high-risk slices that the
// new commits closed, and of nothing else. It warns; only a minimum the design sets (`budgets.min_mutation_score`) makes it fail.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { ASIDE, PPC } from './cisecurity.mjs';
import { git } from './gitmeasure.mjs';
import { mutate } from './lifecycle.mjs';
import { loadProject } from './load.mjs';
import { mutationWanted } from './mutationchoice.mjs';
import { newRange } from './scan.mjs';

const WORKFLOWS = '.github/workflows';
const nameOf = (folder) => `pp${folder ? `-${folder.replace(/[^\w-]+/g, '-')}` : ''}-mutation`;
export const mutationFile = (folder) => `${WORKFLOWS}/${nameOf(folder)}.yml`;

/** The status a slice's file had in a commit, or null when it was not there. */
function statusAt(root, commit, file) {
  try {
    const text = git(root, ['show', `${commit}:./${file}`]);
    return parse(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '')?.status ?? null;
  } catch {
    return null;
  }
}

/** The high-risk slices that the new commits closed, or none when the person did not choose the CI. */
export function closedNow(root, { since, main } = {}) {
  const model = loadProject(root);
  if (mutationWanted(model)?.choice !== 'close-ci') return [];
  const range = newRange(root, since, main);
  const first = () => {
    try {
      return git(root, ['rev-parse', 'HEAD^']).trim(); // nothing says what is new: what the last commit brought
    } catch {
      return null;
    }
  };
  const base = range[2] ? git(root, ['merge-base', 'HEAD', range[2]]).trim() : first();
  return model.slices.filter(({ data, file }) => data.status === 'done' && data.risk && data.audit?.commits?.length && (!base || statusAt(root, base, file) !== 'done')).map((e) => e.data.id).sort();
}

/** Measure them: { ok, text }, where the text is Markdown for the summary of the run. */
export function measureClosed(root, ids, runner) {
  const model = loadProject(root);
  const gate = model.blueprint?.data.budgets?.min_mutation_score;
  if (!ids.length) return { ok: true, text: 'No high-risk slice was closed in these commits: nothing to measure.\n' };
  const out = ['# Would the tests notice a fault?', ''];
  let ok = true;
  for (const id of ids) {
    const { title, audit } = model.slices.find((e) => e.data.id === id).data;
    out.push(`## ${id} ${title}`, '');
    let r;
    try {
      r = mutate(root, { slice: id }, runner);
    } catch (error) {
      out.push('Not known: it could not be measured.', '', '```', error.message, '```', '');
      if (gate !== undefined) ok = false;
      continue;
    }
    if (r.score === null) out.push('Nothing to judge in its files.', '');
    else {
      out.push(`Score ${r.score}${typeof audit.mutation_score === 'number' ? ` (${audit.mutation_score} was recorded at the close)` : ' (it was not measured at the close)'}. ${r.killed + r.timeout} faults noticed, ${r.survivors.length} not.`, '');
      if (gate !== undefined && r.score < gate && !audit.mutation_override_reason) {
        ok = false;
        out.push(`**Below the ${gate} the design asks for.**`, '');
      }
    }
    if (r.unknown) out.push(`Not known for ${r.unknown.flatMap((u) => u.files).join(', ')}: ${r.unknown.map((u) => u.why).join('; ')}`, '');
    if (r.survivors.length) out.push('| Where | The fault no test noticed |', '|---|---|', ...r.survivors.slice(0, 50).map((m) => `| ${m.file}:${m.line} | ${`${m.mutator}: ${m.replacement ?? ''}`.replace(/\s+/g, ' ').replaceAll('|', '\\|').slice(0, 100)} |`), ...(r.survivors.length > 50 ? [`| … | and ${r.survivors.length - 50} more |`] : []), '');
  }
  return { ok, text: `${out.join('\n')}\n` };
}

/** Whether something in the CI measures it already: the workflow of `ppc init`, or a step the project wrote. */
export function mutationInCi(top, host) {
  const dir = join(top, WORKFLOWS);
  const files = host === 'gitlab' ? [join(top, '.gitlab-ci.yml')] : existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => join(dir, f)) : [];
  return files.some((f) => existsSync(f) && /\bmutation --closed\b/.test(readFileSync(f, 'utf8').replace(/^\s*#.*$/gm, '')));
}

/**
 * The workflow. With a pull request per slice it runs there, so what it says comes before the merge; without one, when the main branch gets
 * the slice. The first step looks for a slice to measure, and without one nothing else is installed.
 */
export function mutationWorkflow({ setup, install, tools = [], folder = '', byRequest, main }) {
  const name = nameOf(folder);
  const when = "        if: steps.closed.outputs.slices != ''\n";
  const where = folder ? `        working-directory: ${JSON.stringify(folder)}\n` : '';
  const project = folder ? `'${folder.replaceAll("'", "'\\''")}'` : '.';
  return `name: ${name}

# Written by ppc init (pp-suite) because a person chose to repeat mutation testing in the CI (ppc ask mutation). It is the project's file now: edit
# it freely, ppc init never overwrites it. It works only when a high-risk slice closes. It needs what the tests need: add here what the machine
# does not bring (a database, a language), as in the workflow of the tests.
on:
${byRequest ? '  pull_request:' : `  push:\n    branches: [${JSON.stringify(main)}]`}

permissions:
  contents: read

concurrency:
  group: ${name}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  ${name}:
    runs-on: ubuntu-24.04
    timeout-minutes: 90
    steps:
${setup}${ASIDE}      - name: Fetch the commits kept for slices that were squashed (none, unless the project squashes)
        run: git fetch --quiet origin '+refs/pp/*:refs/pp/*'
      - name: Which high-risk slices did these commits close?
        id: closed
        env:
          SINCE: \${{ github.event.pull_request.base.sha || github.event.before }}
          MAIN: origin/\${{ github.event.repository.default_branch }}
        run: |
          slices="$(${PPC} mutation --closed --list --since "$SINCE" --main "$MAIN" ${project})"
          echo "slices=$slices" >> "$GITHUB_OUTPUT"
          echo "To measure: \${slices:-none}"
${[...tools, install].filter(Boolean).map((c) => `      - run: ${JSON.stringify(c)}\n${when}${where}`).join('')}      - name: Would the tests notice a fault? (it warns; a person decides)
${when}        env:
          SINCE: \${{ github.event.pull_request.base.sha || github.event.before }}
          MAIN: origin/\${{ github.event.repository.default_branch }}
        run: |
          set -o pipefail
          ${PPC} mutation --closed --since "$SINCE" --main "$MAIN" ${project} | tee -a "$GITHUB_STEP_SUMMARY"
          if grep -qE 'faults noticed, [1-9]|^Not known' "$GITHUB_STEP_SUMMARY"; then echo "::warning title=Mutation testing::Some faults are not noticed by any test, or it is not known. See the summary of this run."; fi
`;
}
