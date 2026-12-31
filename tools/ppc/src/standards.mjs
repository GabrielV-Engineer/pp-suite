import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { checkoutOf } from './checkout.mjs';
import { commandProblem } from './pace.mjs';

// How a project handles security, observability, git, CI, experience and code review (`.sddpp/standards.yaml`). pp-suite does not prescribe the
// answer: it makes sure each one is asked, recorded, and read by the rest of the flow. See docs/standards.md.

/** The fixed list. `product` standards also belong in the design, as a quality attribute of kind `attribute` (rule S03). */
export const STANDARDS = [
  {
    id: 'security',
    title: 'Security',
    product: true,
    attribute: 'security',
    components: ['backend', 'database'],
    choices: {
      basic: 'Secrets stay out of the repository, input from outside is validated, and dependencies are checked for known vulnerabilities',
      strict: 'Basic, plus a threat model for each component that handles data, authentication and permissions reviewed in every audit, and security tests',
    },
  },
  {
    id: 'observability',
    title: 'Observability',
    product: true,
    attribute: 'operability',
    components: ['backend', 'infra'],
    choices: {
      errors: 'Errors are logged with enough context to find their cause',
      'logs-metrics': 'Structured logs, plus basic metrics: requests, failures and how long they take',
    },
  },
  {
    id: 'git',
    title: 'Git and pull requests',
    product: false,
    choices: {
      trunk: 'Commit straight to the main branch',
      'branch-per-slice': 'One branch per slice (slice/<id>), merged with a merge commit, so git log --first-parent on the main branch reads one line per slice; never squashed, so ppc check-git still finds each commit',
      'branch-per-slice-pr': 'One branch per slice, merged with a merge commit through a pull request whose description is the slice\'s audit; never squashed. The agent pushes the branch and opens the request as a draft before the slice closes, so its CI is green first; merging it is always the person\'s',
      'branch-per-slice-squash': 'One branch per slice, squashed into one commit on the main branch; ppc finish keeps the audited commits under refs/pp/<id>, which has to be pushed for ppc check-git to find them',
    },
  },
  {
    id: 'ci',
    title: 'CI',
    product: false,
    choices: {
      local: 'No CI: ppc validate --strict and ppc check-git are run by hand before a slice closes',
      github: 'A GitHub Actions workflow runs ppc validate and ppc check-git on every push',
      gitlab: 'A GitLab CI pipeline runs ppc validate and ppc check-git on every push',
    },
  },
  {
    id: 'experience',
    title: 'Experience',
    product: true,
    attribute: 'usability',
    components: ['frontend', 'backend', 'library'],
    choices: {
      glance: 'After a slice, a person looks at what a user would meet (screens, command output, error messages) next to the captures the audit records; it never holds the slice up',
      review: 'Glance, plus a review of the whole against a short rubric when a capability is complete or when asked, where a fresh agent session proposes each finding as debt and the person decides on it',
      external: 'Review, plus a guide for someone other than the builder to try it, where the person decides who and whether, and skipping it blocks nothing',
    },
  },
  {
    id: 'code-review',
    title: 'Code review at the close',
    product: false,
    choices: {
      none: 'No review command runs when a slice closes; the tests and ppc check-git are the checks',
      light: "Claude Code's /code-review at its low level runs before a feature or fix slice closes, and each finding it reports becomes proposed debt",
      full: "Light, plus Claude Code's /simplify before the audit, which applies its cleanups inside the slice's components; costs more per slice",
    },
  },
  {
    // optional: a project that says nothing about it gets no warning, no question and no turn (docs/standards.md, "Production")
    id: 'production',
    title: 'Production',
    product: false,
    optional: true,
    choices: {
      platform: 'The hosting platform deploys when the main branch changes; pp-suite never deploys, and the command that checks, if there is one, says whether the version answers',
      'on-approval': 'A person picks the deploy in the question panel, and only then the project\'s own command runs; going back works the same way',
    },
  },
  {
    // optional: asked once, when a high-risk slice is planned (docs/mutation-testing.md)
    id: 'mutation',
    title: 'Mutation testing',
    product: false,
    optional: true,
    custom: false,
    choices: {
      close: 'Before a high-risk slice closes, small faults are put in its code, one at a time, to see which ones no test notices',
      'close-ci': 'The same, and the CI repeats it on a clean machine when that slice closes',
    },
  },
];
export const BY_ID = new Map(STANDARDS.map((s) => [s.id, s]));
/** The ones every project is asked about; an optional one is decided only when somebody brings it up. */
export const ASKED = STANDARDS.filter((s) => !s.optional);

/** What the production standard carries: the project's own commands, each on one line. */
export const PRODUCTION_COMMANDS = [
  { flag: 'deploy', field: 'deploy_command', label: 'Deploys with', words: 'deploys' },
  { flag: 'verify', field: 'verify_command', label: 'Checks with', words: 'checks that the version answers' },
  { flag: 'rollback', field: 'rollback_command', label: 'Returns with', words: 'goes back to the previous version' },
  { flag: 'ready', field: 'ready_command', label: 'Asks first', words: 'says whether the commit may be deployed' },
  { flag: 'errors', field: 'errors_command', label: 'Lists errors', words: 'lists the errors in service' },
  { flag: 'alerts', field: 'alerts_command', label: 'Lists alerts', words: 'lists the alerts of what is in service' },
];
/** The ones that can name several tools: a team that uses Sentry, Grafana and PagerDuty has three commands, each read by itself. */
const SEVERAL = new Set(['errors', 'alerts']);
/**
 * The commands of a field, one by one. They are kept in one line, and not in a list, so that the line of the field says all that will run:
 * it is the one the guard refuses to an agent. `;;` means nothing between two commands of a shell, so it cannot be part of one.
 */
export const splitCommands = (text) => String(text ?? '').split(';;').map((x) => x.trim()).filter(Boolean);
// The usual shapes of a secret written in a command; it does not know every one.
const SECRET = [
  /(token|secret|passw(or)?d|api[_-]?key)\s*=\s*\S/i,
  /--?(token|secret|passw(or)?d|api-?key)\s+[^\s-]/i,
  /\bbearer\s+\S/i,
  /:\/\/[^\s/:@]+:[^\s/@]+@/,
];
/**
 * Why a production command cannot be recorded, or null. A variable (`$DEPLOY_TOKEN`) is refused too (commandProblem): between the double
 * quotes of the panel's command the shell would put its value there, and the value would end up in git.
 */
export function productionProblem(command, flag) {
  if (/;;/.test(String(command))) {
    if (!SEVERAL.has(flag)) return 'it takes one command: only the errors and the alerts can come from several, separated by " ;; "';
    const parts = String(command).split(';;');
    return parts.length > 6 ? 'it takes six commands at most' : parts.map((x) => productionProblem(x, flag)).find(Boolean) ?? null;
  }
  if (SECRET.some((x) => x.test(String(command)))) return 'it seems to carry a secret, and .sddpp/standards.yaml is in git: put the command in a script of the project that reads it from the environment';
  return commandProblem(String(command).trim());
}
export const CUSTOM = 'custom';

export const TRIGGERS = {
  git_remote: 'the repository gets a remote',
  ci_config: 'a CI configuration appears (.github/workflows or .gitlab-ci.yml)',
  backend_component: 'the design gets a backend component',
  database_component: 'the design gets a database component',
  infra_component: 'the design gets an infra component',
  high_risk_slice: 'another high-risk slice is planned',
};

/** Whether `choice` is valid for the standard: one of its own, or custom. */
export const validChoice = (id, choice) => (choice === CUSTOM && BY_ID.get(id)?.custom !== false) || Object.hasOwn(BY_ID.get(id)?.choices ?? {}, choice);
/** Product standards and optional ones may be not needed; every project uses git and runs its checks somewhere. */
export const mayBeNotNeeded = (id) => BY_ID.get(id)?.product === true || BY_ID.get(id)?.optional === true;

// Hosting platforms that deploy by themselves when the main branch changes, by the file they read.
const HOSTING_FILES = ['vercel.json', 'netlify.toml', 'render.yaml'];

/** What the project's own files say, for the triggers and the recommendations. Reads git; never throws. */
export function projectFacts(root) {
  let gitRemote = null;
  try {
    const remotes = execFileSync('git', ['remote', '-v'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    gitRemote = remotes.split('\n').find(Boolean)?.split(/\s+/)[1] ?? null;
  } catch {
    // not a git repository
  }
  const ciConfig = [];
  const top = checkoutOf(root)?.top ?? root; // GitHub and GitLab read their files there, and the project may be a folder of the repository
  const workflows = join(top, '.github/workflows');
  if (existsSync(workflows) && readdirSync(workflows).some((f) => /\.ya?ml$/.test(f))) ciConfig.push('.github/workflows');
  if (existsSync(join(top, '.gitlab-ci.yml'))) ciConfig.push('.gitlab-ci.yml');
  const hosting = HOSTING_FILES.filter((f) => existsSync(join(root, f)));
  return { gitRemote, ciConfig, hosting };
}

const kinds = (bp) => new Set((bp?.components ?? []).map((c) => c.kind));

/** Whether a trigger has happened, from the design and the facts. */
export function triggerFired(trigger, bp, facts = {}) {
  if (trigger === 'git_remote') return Boolean(facts.gitRemote);
  if (trigger === 'ci_config') return (facts.ciConfig ?? []).length > 0;
  const kind = /^(backend|database|infra)_component$/.exec(trigger)?.[1];
  return Boolean(kind && kinds(bp).has(kind));
}

const host = (remote) => (/github\.com/i.test(remote ?? '') ? 'github' : /gitlab/i.test(remote ?? '') ? 'gitlab' : null);

/** The recommended answer for each standard, with the reason, from the design and the repository. */
export function recommend(bp, facts = {}) {
  const has = kinds(bp);
  const named = (list) => list.filter((k) => has.has(k)).join(' and ');
  const security = has.has('backend') || has.has('database')
    ? { decision: 'adopt', choice: 'basic', why: `The design has a ${named(['backend', 'database'])} component: data crosses a boundary or is stored` }
    : { decision: 'not_needed', reason: 'The design has no backend and no database component', why: 'The design has no backend and no database component: nothing stores data or takes it from outside' };
  const observability = has.has('backend') || has.has('infra')
    ? { decision: 'adopt', choice: 'errors', why: `The design has a ${named(['backend', 'infra'])} component: something runs where a failure is not seen` }
    : { decision: 'not_needed', reason: 'The design has no backend and no infra component', why: 'The design has no backend and no infra component: failures show where the person is looking' };
  const git = facts.gitRemote
    ? { decision: 'adopt', choice: 'branch-per-slice', why: 'The repository is shared or published: with a merge commit per slice, git log --first-parent on the main branch reads one line per slice, and every commit stays for ppc check-git' }
    : { decision: 'adopt', choice: 'trunk', why: 'The repository has no remote: one person, one history, and the simplest way to work; a branch per slice reads better once others read the history' };
  const platform = host(facts.gitRemote);
  const ci = platform
    ? { decision: 'adopt', choice: platform, why: `The remote is on ${platform === 'github' ? 'GitHub' : 'GitLab'}: a pipeline there runs ppc validate and ppc check-git on every push` }
    : facts.gitRemote
      ? { decision: 'adopt', choice: 'local', why: 'The remote is neither on GitHub nor on GitLab: run the checks by hand, or describe your CI as a custom choice' }
      : { decision: 'later', trigger: 'git_remote', why: 'The repository has no remote yet, and CI needs one: ask again when it gets one' };
  const experience = has.has('frontend')
    ? { decision: 'adopt', choice: 'review', why: 'The design has a frontend component: people meet it on screens, and what the whole looks like matters more than each piece' }
    : has.has('backend') || has.has('library')
      ? { decision: 'adopt', choice: 'glance', why: `The design has a ${named(['backend', 'library'])} component: a person meets it through its API, its output or its errors` }
      : { decision: 'not_needed', reason: 'The design has no frontend, backend or library component', why: 'The design has no frontend, backend or library component: nothing a person uses directly' };
  const codeReview = has.has('frontend') || has.has('backend') || has.has('library')
    ? { decision: 'adopt', choice: 'light', why: `The design has a ${named(['frontend', 'backend', 'library'])} component: code a person runs or calls, where a bug the tests miss reaches them` }
    : { decision: 'adopt', choice: 'none', why: 'The design has no frontend, backend or library component: the tests and ppc check-git are enough' };
  const hosting = facts.hosting ?? [];
  const production = hosting.length
    ? { decision: 'adopt', choice: 'platform', why: `The repository has ${hosting.join(' and ')}: that platform usually deploys when the main branch changes` }
    : { decision: 'adopt', choice: 'on-approval', why: 'Nothing in the repository says that a platform deploys it: if it goes to production, the click is yours' };
  const mutation = platform
    ? { decision: 'adopt', choice: 'close-ci', why: 'Only high-risk slices are measured, so the CI repeats it a few times in the life of the project' }
    : { decision: 'adopt', choice: 'close', why: 'Only high-risk slices are measured, where a fault nobody notices costs the most' };
  return { security, observability, git, ci, experience, 'code-review': codeReview, production, mutation };
}

/** The git standard's choice when it asks for a branch per slice; null for trunk, a custom rule or no decision. */
const branchChoice = (list = []) => {
  const git = list.find((s) => s.id === 'git');
  return git?.decision === 'adopt' && /^branch-per-slice/.test(git.choice ?? '') ? git.choice : null;
};
export const sliceBranch = (id) => `slice/${id}`;

/** What `ppc start` says about the branch a slice is built on, or undefined when there is nothing to do (`current`: the branch checked out). */
export function branchAtStart(list, id, current) {
  if (!branchChoice(list) || current === sliceBranch(id)) return undefined;
  return `Before the first commit, from the main branch: git switch -c ${sliceBranch(id)} (what ppc wrote comes along uncommitted; if the branch exists, git switch ${sliceBranch(id)})`;
}

/** Where the audited commits of a slice are kept when its branch does not reach the main branch as it is. */
export const KEEP_REFS = 'refs/pp';
export const keepRef = (id) => `${KEEP_REFS}/${id}`;
export const byPullRequest = (list) => branchChoice(list) === 'branch-per-slice-pr';
export const squashes = (list) => branchChoice(list) === 'branch-per-slice-squash';

/** How a slice gets to the main branch: `request` or `squash` (a pull request), `custom` (the person's own words), or `here`, with a merge on this machine. */
export const customGit = (list = []) => list.find((s) => s.id === 'git' && s.decision === 'adopt' && s.choice === CUSTOM)?.details;
export const howJoined = (list) => (byPullRequest(list) ? 'request' : squashes(list) ? 'squash' : customGit(list) !== undefined ? 'custom' : 'here');
/** The subject of a slice's merge commit. The title goes into a shell command between double quotes. */
export const mergeSubject = ({ id, title }) => `merge(${id}): ${String(title ?? '').replace(/["`$\\!]/g, '').replace(/\s+/g, ' ').trim()}`;

/** What `ppc finish` says about bringing the slice to the main branch, or undefined without a branch per slice. */
export function mergeAtFinish(list, { id, title }) {
  const choice = branchChoice(list);
  if (!choice) return undefined;
  const subject = mergeSubject({ id, title });
  if (choice === 'branch-per-slice-squash') return `After that commit: git push origin ${sliceBranch(id)} ${keepRef(id)}, and a pull request squashed under the title "${subject}" (a title such as build(${id}) would name code the audit does not list, C10). Start the next slice from the main branch once it is merged: until then the main branch does not know this one is closed`;
  if (choice === 'branch-per-slice-pr') return `After that commit: push it and run /pp-pr ${id}, which puts the slice's audit in the pull request from ${sliceBranch(id)}, titled "${subject}" (it opens the request if there is none), and asks the person whether to merge it with a merge commit. Start the next slice from the main branch once it is merged: until then the main branch does not know this one is closed`;
  return `After that commit, on the main branch: git merge --no-ff ${sliceBranch(id)} -m "${subject}"`;
}

/** One answer in a few words: "basic", "later: when the repository gets a remote", "not needed: <reason>". */
export function describeAnswer(a) {
  if (!a || a.decision === 'pending') return 'undecided';
  if (a.decision === 'adopt') return a.choice === CUSTOM ? `custom: ${a.details}` : a.choice;
  if (a.decision === 'later') return `later, when ${TRIGGERS[a.trigger] ?? a.trigger}`;
  return `not needed: ${a.reason}`;
}

const row = (label, text) => `    ${`${label}:`.padEnd(15)}${text}`;

/** The standards in plain words: what was decided, or what is recommended and why, and how to decide. */
export function renderStandards(list = [], recommended = {}, { bp, facts, only } = {}) {
  const byId = new Map(list.map((s) => [s.id, s]));
  const out = [];
  const undecided = ASKED.filter((s) => !byId.get(s.id) || byId.get(s.id).decision === 'pending');
  if (!only) out.push(undecided.length ? `${ASKED.length - undecided.length} of ${ASKED.length} standards decided.` : 'Every standard is decided.', '');
  for (const s of STANDARDS.filter((x) => !only || x.id === only)) {
    const own = byId.get(s.id);
    const decided = own && own.decision !== 'pending';
    out.push(`  ${s.id}  ${s.title}${s.optional ? ` (optional: ${s.id === 'production' ? 'only for a project that is deployed' : 'only for high-risk slices'})` : ''}`);
    if (decided) {
      out.push(row('Decided', `${describeAnswer(own)} (${own.decided_by}, ${own.decided_on})`));
      if (own.decision === 'adopt' && own.choice !== CUSTOM) out.push(row('Means', s.choices[own.choice]));
      if (s.id === 'experience' && own.decision === 'adopt') {
        out.push(row('Measures with', own.measure_command ?? (own.measure_declined ? `nothing: the quality targets are not measured, by decision (${own.measure_declined})` : 'not declared: the quality targets are declared, not measured. To give a command:  ppc ask experience --measure "<command>"  (or decide that none does:  ppc ask experience --no-measure)')));
        out.push(row('Tools allowed', own.allowed_tools?.length ? own.allowed_tools.join(', ') : 'none authorized. To authorize some:  ppc ask experience --tools "<a,b>"'));
      }
      if (s.id === 'production' && own.decision === 'adopt') {
        for (const { field, label, flag } of PRODUCTION_COMMANDS) {
          if (flag === 'deploy' && own.choice === 'platform') continue;
          out.push(row(label, own[field] ?? `nothing. To give a command:  ppc ask production --${flag} "<command>"`));
        }
      }
      if (s.id === 'mutation' && own.mutation_command) out.push(row('Runs', own.mutation_command));
      if (own.decision === 'later' && bp && triggerFired(own.trigger, bp, facts)) out.push(row('Ask again', `${TRIGGERS[own.trigger]} has happened`));
    }
    const r = recommended[s.id];
    if (r && !decided) out.push(row('Recommended', `${describeAnswer(r)} — ${r.why}`));
    out.push(row('Choices', [...Object.keys(s.choices), ...(s.custom === false ? [] : [CUSTOM])].join(', ') + `; or later${mayBeNotNeeded(s.id) ? ', or not needed' : ''}`));
    out.push(`    To decide it in the panel:  ppc ask ${s.id}`, '');
  }
  if (!only && undecided.length) out.push('To take every recommendation for what is undecided:  ppc ask standards');
  return `${out.join('\n').replace(/\n+$/, '')}\n`;
}

/**
 * The adopted standards in one line, for the constitution; null when none is adopted. A custom rule is named, not quoted: the
 * block is loaded into every session and stays under 2,000 characters, and the card and `ppc standards` show the person's words.
 */
export function standardsLine(list = []) {
  const adopted = STANDARDS.map((s) => list.find((x) => x.id === s.id)).filter((x) => x?.decision === 'adopt');
  if (!adopted.length) return null;
  return `- Standards (\`ppc standards\` explains them, \`/pp-standards\` changes them): ${adopted.map((a) => `${a.id} ${a.choice}`).join(', ')}. Follow them in every slice.`;
}

/** The adopted standards that apply to a slice touching components of these kinds: [{ id, text }]. */
export function standardsFor(list = [], sliceKinds = new Set()) {
  const out = [];
  for (const s of STANDARDS) {
    const own = list.find((x) => x.id === s.id);
    if (own?.decision !== 'adopt') continue;
    if (s.id === 'git' && own.choice === 'trunk') continue;
    if (s.components && !s.components.some((k) => sliceKinds.has(k))) continue;
    if (!s.components && s.id !== 'git') continue;
    out.push({ id: s.id, text: own.choice === CUSTOM ? `custom: ${own.details}` : `${own.choice}: ${s.choices[own.choice]}` });
  }
  return out;
}
