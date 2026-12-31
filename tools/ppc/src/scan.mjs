// Secrets in the commits (Gitleaks) and dependencies with a known vulnerability (OSV-Scanner): docs/standards.md, "Secrets and dependencies".
// The tools are the person's to install. One that is missing or fails gives `unknown`, which nobody may read as "nothing found".

import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { checkoutOf } from './checkout.mjs';
import { git } from './gitmeasure.mjs';

const LEAK = 42; // Gitleaks ends with 1 for a secret and for an error of its own, so it is told to use another number
const IGNORE = '.gitleaksignore';
/** What names one finding: commit, file, rule and line. Nothing a shell would read as its own. */
const FINGERPRINT = /^[0-9a-f]{40}:[\w./@+-]+:[\w-]+:\d+$/;
const ZERO = /^0*$/;

/** How `ppc secrets --pre-push` ends when it finds one. Not 1 or 2, which a `ppc` from before this command, or one that breaks, ends with. */
export const PUSH_STOPPED = 10;

/** The hook `ppc init` writes. Without `ppc` nobody can look, so it says so and lets the push go: the CI looks again. */
export const PRE_PUSH = `#!/bin/sh
# Written by ppc init (pp-suite): looks for secrets in the commits a push would publish.
if ! command -v ppc >/dev/null 2>&1; then
  echo "pp-suite: ppc is not on the PATH, so it is not known whether this push carries a secret" >&2
  exit 0
fi
ppc secrets --pre-push "$1"
case $? in
  0) exit 0 ;;
  ${PUSH_STOPPED}) exit 1 ;;
esac
echo "pp-suite: ppc could not look, so it is not known whether this push carries a secret" >&2
exit 0
`;

const lastLine = (text) => String(text ?? '').trim().split('\n').at(-1).trim();
const unknown = (why) => ({ state: 'unknown', why });
const cannotRun = (r, name) => (r.error?.code === 'ENOENT' ? `${name} is not installed on this machine` : r.error ? `${name} could not run: ${r.error.message}` : '');

/** Which commits a push publishes, from what git tells its pre-push hook: those the remote does not have. Null when it only deletes. */
export function pushRange(root, remote, input) {
  const refs = input.split('\n').filter(Boolean).map((l) => l.split(' '));
  const shas = refs.map(([, sha]) => sha).filter((sha) => !ZERO.test(sha));
  if (!shas.length) return null;
  const known = git(root, ['remote']).split('\n').includes(remote) && /^[\w.-]+$/.test(remote);
  return [...shas, '--not', ...(known ? [`--remotes=${remote}`] : refs.map(([, , , sha]) => sha).filter((sha) => sha && !ZERO.test(sha) && has(root, sha)))];
}

const quiet = (root, args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
};
const has = (root, ref) => /^[\w./~^-]+$/.test(ref) && !ref.startsWith('-') && quiet(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) !== null;

/**
 * Which commits are new, for a CI: those after `since`. A new branch has none, and after a forced push it is gone: then those the main branch
 * lacks. On the main branch itself nothing says what is new, so all of them.
 */
export function newRange(root, since, main) {
  if (since && !ZERO.test(since) && has(root, since)) return ['HEAD', '--not', since];
  if (main && has(root, main) && quiet(root, ['rev-list', '--count', 'HEAD', '--not', main]) !== '0') return ['HEAD', '--not', main];
  return ['HEAD'];
}

/** In a merge Gitleaks keeps git's `b/` before the name. Its own id has it too, and has to stay as it is for Gitleaks to know it again. */
const nameIn = (top, { File, Commit }) => (File.startsWith('b/') && quiet(top, ['cat-file', '-e', `${Commit}:${File}`]) === null ? File.slice(2) : File);

/** The secrets in some commits: { state: 'none' | 'found' | 'unknown', commits, found, why }. What it found is never returned, only where. */
export function scanSecrets(root, range = ['HEAD', '--not', '--remotes']) {
  const top = checkoutOf(root)?.top;
  // Gitleaks says "no leaks found" when git fails, so git is asked first
  const commits = top ? quiet(top, ['rev-list', '--count', ...range]) : null;
  if (commits === null) return unknown('git cannot list the commits to look at');
  if (commits === '0') return { state: 'none', commits: 0, found: [] };
  const out = mkdtempSync(join(tmpdir(), 'ppc-secrets-'));
  try {
    const report = join(out, 'report.json');
    // --remerge-diff: without it, what a person wrote while resolving a merge is in no patch, and is not seen
    const r = spawnSync('gitleaks', ['git', top, '--no-banner', '--no-color', '--redact', '--ignore-gitleaks-allow', '--log-level=error', `--exit-code=${LEAK}`, `--gitleaks-ignore-path=${top}`, '--report-format=json', `--report-path=${report}`, `--log-opts=--remerge-diff ${range.join(' ')}`], {
      cwd: top, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GITLEAKS_'))),
    });
    const why = cannotRun(r, 'gitleaks');
    if (why) return unknown(why);
    if (![0, LEAK].includes(r.status) || r.stderr.trim()) return unknown(`gitleaks did not finish its work (${lastLine(r.stderr) || `exit ${r.status}`})`);
    const found = JSON.parse(readFileSync(report, 'utf8') || '[]').map((f) => ({ id: f.Fingerprint, rule: f.RuleID, file: nameIn(top, f), line: f.StartLine, commit: f.Commit }));
    return { state: found.length || r.status === LEAK ? 'found' : 'none', commits: Number(commits), found };
  } catch (error) {
    return unknown(`the report of gitleaks cannot be read (${error.message})`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

export function renderSecrets(s) {
  if (s.state === 'unknown') return `Secrets: not known, because ${s.why}. Nobody looked.\n`;
  if (s.state === 'none') return s.commits ? `Secrets: none found in ${s.commits} new commit${s.commits === 1 ? '' : 's'}.\n` : 'Secrets: there is no new commit to look at.\n';
  return `${[
    `Secrets: ${s.found.length} possible in ${s.commits} new commit${s.commits === 1 ? '' : 's'}. What was found is not shown.`,
    ...s.found.flatMap((f) => [`  ${f.file}:${f.line} (${f.rule}), commit ${f.commit.slice(0, 7)}`, `    ${f.id}`]),
    'If it is real: make a new one and turn the old one off wherever it is used, if anybody else could have seen it; then take it out of the commit itself, since a later commit that deletes it leaves it in the history.',
    'If it is not a secret, a person says so: ppc ask secret --secret "<the line under it>" --reason "<why it is not one>"',
  ].join('\n')}\n`;
}

/** Why a finding cannot be allowed by `ppc`, or ''. */
export const secretProblem = (id) => (FINGERPRINT.test(id ?? '') ? '' : `it takes the line \`ppc secrets\` prints under the finding, as it is; if the name of the file has a space or a sign, a person adds that line to ${IGNORE} by hand`);

/** Record that a person says a finding is not a secret, with the reason, where Gitleaks reads it. */
export function allowSecret(root, id, { by, reason, now = new Date() }) {
  const file = join(checkoutOf(root)?.top ?? root, IGNORE);
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (before.split('\n').includes(id)) return `${id} was allowed already`;
  appendFileSync(file, `${before && !before.endsWith('\n') ? '\n' : ''}# ${by}, ${now.toISOString().slice(0, 10)}: ${reason.replace(/\s+/g, ' ').trim()}\n${id}\n`);
  return `Recorded in ${IGNORE}. Commit it, so the CI reads it too.`;
}

/** The known vulnerabilities of what the lock files name: { state: 'none' | 'found' | 'nothing' | 'unknown', found, why }. It asks api.osv.dev. */
export function scanDependencies(root) {
  const r = spawnSync('osv-scanner', ['scan', 'source', '--recursive', '--format=json', root], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const why = cannotRun(r, 'osv-scanner');
  if (why) return unknown(why);
  if (r.status === 128) return { state: 'nothing', found: [] };
  if (r.status === 0) return { state: 'none', found: [] };
  if (r.status !== 1) return unknown(`osv-scanner did not finish its work (${lastLine(r.stderr) || `exit ${r.status}`})`);
  try {
    const found = JSON.parse(r.stdout).results.flatMap(({ source, packages }) => packages.map((p) => ({
      name: p.package.name, version: p.package.version, ecosystem: p.package.ecosystem, file: relative(root, source.path) || source.path,
      ids: p.groups.map((g) => g.ids[0]), worst: Math.max(0, ...p.groups.map((g) => Number(g.max_severity) || 0)),
      fixed: [...new Set(p.vulnerabilities.flatMap((v) => (v.affected ?? []).filter((a) => a.package?.name === p.package.name).flatMap((a) => (a.ranges ?? []).flatMap((x) => (x.events ?? []).map((e) => e.fixed))).filter(Boolean)))],
    })));
    return { state: 'found', found: found.sort((a, b) => b.worst - a.worst) };
  } catch (error) {
    return unknown(`the report of osv-scanner cannot be read (${error.message})`);
  }
}

export function renderDependencies(d) {
  if (d.state === 'unknown') return `Dependencies: not known, because ${d.why}. Nobody looked.\n`;
  if (d.state === 'nothing') return 'Dependencies: OSV-Scanner found no lock file it can read, so there was nothing to look at.\n';
  if (d.state === 'none') return 'Dependencies: none with a known vulnerability.\n';
  return `${[
    `Dependencies: ${d.found.length} with a known vulnerability (worst first, 10 is the most severe).`,
    ...d.found.map((p) => `  ${p.name} ${p.version} (${p.ecosystem}, ${p.file}): ${p.ids.length} known, the worst ${p.worst || 'not rated'}; ${p.fixed.length ? `fixed in ${p.fixed.slice(0, 4).join(', ')}` : 'no version with a fix is known'}. ${p.ids.slice(0, 3).join(', ')}${p.ids.length > 3 ? '...' : ''}`),
    'Whether each one reaches this project is for a person to judge.',
  ].join('\n')}\n`;
}
