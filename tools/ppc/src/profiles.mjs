// The profiles of `/pp-settings` (docs/settings-plan.md): how much checking a project gets, as starting values for five standards. Each one
// starts from what `recommend` says for this project, so there is one source of defaults: Basic is that, and Light and Strict change the
// choice where the project needs the standard at all. They say nothing about tools, commands, limits, CI, production or mutation testing.

export const PROFILES = {
  light: {
    label: 'Light',
    about: 'The least that is safe: you look at each slice, and no review runs.',
    choices: { 'code-review': 'none', experience: 'glance', security: 'basic', observability: 'errors', git: 'trunk' },
  },
  basic: { label: 'Basic', about: 'Some review on every slice: what pp-suite recommends for this project.', choices: {} },
  strict: {
    label: 'Strict',
    about: 'Every slice is reviewed in depth. It takes longer and costs more.',
    choices: { 'code-review': 'full', experience: 'review', security: 'strict', observability: 'logs-metrics', git: 'branch-per-slice-pr' },
  },
};
/** The standards a profile fills, in the order they are shown. */
export const PROFILE_STANDARDS = ['code-review', 'experience', 'security', 'observability', 'git'];

/** What a profile answers for each of its standards, from the recommendations of this project (`recommend`). */
export function valuesOf(name, recommended) {
  return Object.fromEntries(PROFILE_STANDARDS.map((id) => {
    const { why, ...plain } = recommended[id];
    const choice = PROFILES[name].choices[id];
    // what does not apply stays as it is recommended: not needed, no code to review, or no remote to open a pull request in
    const apart = plain.decision !== 'adopt' || (id === 'code-review' && plain.choice === 'none') || (id === 'git' && plain.choice === 'trunk');
    return [id, apart || !choice ? plain : { ...plain, choice }];
  }));
}
