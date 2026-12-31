// Whether a project measures how much its tests notice (docs/mutation-testing.md): a person's choice, the optional standard `mutation`. It is asked
// once, when the first high-risk slice is planned, and can be changed at any time with `ppc ask mutation`. A project with no such slice never
// hears of it.

import { riskOf } from './policy.mjs';
import { groupFiles } from './mutators/index.mjs';
import { measurable } from './mutationsetup.mjs';
import { generatedGlobs, testGlobs } from './testpaths.mjs';

const listOf = (model) => model.standards?.data?.standards ?? [];
export const mutationStandard = (model) => listOf(model).find((s) => s.id === 'mutation' && s.decision !== 'pending');
/** The yes of a person: { choice, mutation_command } or undefined. */
export const mutationWanted = (model) => {
  const own = mutationStandard(model);
  return own?.decision === 'adopt' ? own : undefined;
};
export const mutationCommand = (model) => mutationWanted(model)?.mutation_command;
export const globsOf = (model) => ({ generated: generatedGlobs(model.blueprint?.data), tests: testGlobs(model.blueprint?.data) });

const number = (id) => Number(/\d+$/.exec(id ?? '')?.[0] ?? 0);
const riskyAhead = (model) => model.slices.map((e) => e.data).filter((s) => s.risk && !['done', 'dropped'].includes(s.status));
/** The last high-risk slice there is, which a "later" remembers: the next one after it asks again. */
export const lastRisky = (model) => model.slices.map((e) => e.data).filter((s) => s.risk).map((s) => s.id).sort((a, b) => number(b) - number(a))[0];

/** The high-risk slice that makes the question due, or null: nobody decided, or it was left for later and there is a newer one. */
export function mutationDue(model) {
  if (model.blueprint?.data.budgets?.min_mutation_score !== undefined) return null; // the gate of the design already runs it at each close
  const own = mutationStandard(model);
  if (own && own.decision !== 'later') return null;
  return riskyAhead(model).find((s) => !own || number(s.id) > number(own.after)) ?? null;
}

/** What is left to do once a person said yes, for `ppc next`: a high-risk slice is ahead and no small run has worked here. */
export const setupDue = (model, facts) => (mutationWanted(model) && !facts?.mutationProved && !model.slices.some((e) => typeof e.data.audit?.mutation_score === 'number') ? riskyAhead(model)[0] ?? null : null);

const HOSTS = { github: 'GitHub', gitlab: 'GitLab' };
/** The CI a project keeps its checks in, if `ppc` knows it. */
export const ciHost = (model) => {
  const ci = listOf(model).find((s) => s.id === 'ci' && s.decision === 'adopt')?.choice;
  return Object.hasOwn(HOSTS, ci ?? '') ? ci : null;
};

/** The tools for the code this project has, in words, with what each licence asks. */
function toolWords(model) {
  const tools = [...new Set(groupFiles(model.root, measurable(model.root, globsOf(model))).groups.map((g) => g.tool))];
  if (!tools.length) return 'The tool depends on the language, and there is no code yet to tell it.';
  return `${tools.map((t) => `${t.languages.join(' and ')}: ${t.name} (${t.licence}${t.paid ? `. ${t.paid}` : ''})`).join('; ')}.`;
}

const WORDS = { close: 'Yes, at each close', 'close-ci': 'Yes, at each close and again in the CI' };
export const nowWords = (own) => (!own ? 'not decided' : own.decision === 'adopt' ? { close: 'on, at each close', 'close-ci': 'on, at each close and again in the CI' }[own.choice] : own.decision === 'later' ? 'left for later' : 'off');

/** The question: yes (here, or here and in the CI), later or no. It says what there is now, so it also turns it on and off. */
export function askMutationStandard(model, choose) {
  const own = mutationStandard(model);
  const slice = riskyAhead(model)[0];
  const gate = model.blueprint.data.budgets?.min_mutation_score;
  const host = HOSTS[ciHost(model)];
  const now = own?.decision === 'adopt' ? own.choice : own?.decision;
  const options = [
    ...(host ? [['close-ci', choose(`${WORDS['close-ci']}${now ? '' : ' (recommended)'}`, 'ppc decide-standard mutation --adopt close-ci', `The same, and ${host} repeats it on a clean machine when such a slice closes. It spends minutes of CI only then, and warns`)]] : []),
    ['close', choose(`${WORDS.close}${now || host ? '' : ' (recommended)'}`, 'ppc decide-standard mutation --adopt close', 'Before a high-risk slice closes, and only then; it holds nothing up. Claude Code installs and sets up the tool after your yes')],
    ['later', choose('Later', 'ppc decide-standard mutation --later --trigger high_risk_slice', 'You are asked again when another high-risk slice is planned')],
    ['not_needed', choose(own?.decision === 'adopt' ? 'Turn it off' : 'No', 'ppc decide-standard mutation --not-needed --reason "not needed, decided in the panel"', own?.decision === 'adopt' ? 'It is not run or offered again. The tool and the scores already recorded stay' : 'It is not offered again; ppc ask mutation turns it on another day')],
  ].filter(([id]) => id !== now).map(([, option]) => option);
  if (now) options.push({ label: 'Leave it as it is', description: 'Nothing changes' });
  const why = slice ? ` ${slice.id} "${slice.title}" is high risk (${riskOf(slice)}).` : '';
  const kept = gate === undefined ? '' : ` The design asks for a score of at least ${gate}, which each close measures whatever you answer here: that is changed with a change request.`;
  return { questions: [{
    question: `Check that the tests of high-risk slices would notice a fault?${now ? ` Now: ${nowWords(own)}.` : ''}${why} Tests can pass and notice nothing: mutation testing puts small faults in the code, one at a time, and says which ones no test sees. It runs the tests many times, so it takes minutes. ${toolWords(model)}${kept}`,
    header: 'Mutation', multiSelect: false, options: options.slice(0, 4),
  }] };
}

/** The question that registers the command of the project, for what `ppc` cannot work out. */
export const askMutationCommand = (command, choose) => ({ questions: [{
  question: `Measure the tests with this command? \`${command}\` Why: ppc cannot work out by itself how to do it here. It gets the files in PP_MUTATION_FILES, one per line, and writes its report where PP_MUTATION_REPORT says. Read it first: it is what will run.`,
  header: 'Mutation', multiSelect: false, options: [
    choose('Yes, record it', `ppc decide-standard mutation --command "${command}"`, 'It takes the place of the tools ppc knows, for every language of the project'),
    { label: 'Not yet', description: 'Nothing is recorded; to name another command, choose Other' }],
}] });
