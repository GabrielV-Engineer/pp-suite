// The workflow that looks for secrets and vulnerable dependencies on every push (docs/standards.md, "Secrets and dependencies"). It runs the same
// `ppc` commands a person runs, and not the scanners alone: Gitleaks by itself says that all is well when git fails.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const WORKFLOWS = '.github/workflows';
const LOOKS = { secrets: /gitleaks|trufflehog|ppc(\.mjs"?)? secrets/i, dependencies: /osv-scanner|trivy(-action|\s+(fs|filesystem|repo|repository|image|rootfs)\b)|(npm|pnpm|yarn|pip-|cargo )audit|audit-ci|dependency-review|ppc(\.mjs"?)? dependencies/i };
export const PPC = 'node "$RUNNER_TEMP/pp-suite/tools/ppc/bin/ppc.mjs"';

/** The scanners whose report `ppc findings` reads (docs/standards.md, "What a scanner finds"), each in a workflow of its own. */
export const SCANNERS_CI = {
  trivy: { path: `${WORKFLOWS}/pp-trivy.yml`, looks: /trivy|checkov|tfsec|kics|terrascan/i, what: 'faults in the images, Terraform and Kubernetes files', run: 'trivy config --format sarif --output trivy.sarif .' },
  semgrep: { path: `${WORKFLOWS}/pp-semgrep.yml`, looks: /semgrep/i, what: 'faults in the code', run: 'semgrep scan --config p/default --metrics=off --sarif --output semgrep.sarif .' },
};
const OWN = Object.values(SCANNERS_CI).map((s) => s.path);

/** The text of what the CI runs, without comments and without those two workflows unless asked: they look at neither secrets nor dependencies. */
function ciText(top, host, { all = false } = {}) {
  const dir = join(top, WORKFLOWS);
  const files = host === 'gitlab' ? [join(top, '.gitlab-ci.yml')] : existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f) && (all || !OWN.includes(`${WORKFLOWS}/${f}`))).map((f) => join(dir, f)) : [];
  return files.filter((f) => existsSync(f)).map((f) => readFileSync(f, 'utf8').replace(/^\s*#.*$/gm, '')).join('\n');
}
export const scannerInCi = (top, host, id) => SCANNERS_CI[id].looks.test(ciText(top, host, { all: true }));

/** Which of the two nobody does in the CI. What the project already has counts, with whatever tool. */
export function missingScans(top, host) {
  const text = ciText(top, host);
  const bot = ['.github/dependabot.yml', '.github/dependabot.yaml', 'renovate.json', '.github/renovate.json'].some((f) => existsSync(join(top, f)));
  return Object.keys(LOOKS).filter((what) => !LOOKS[what].test(text) && !(what === 'dependencies' && bot));
}

const install = ({ version, linux_x64: { url, sha256 } }, name) => `      - name: Install ${name} ${version}
        run: |
          mkdir -p "$RUNNER_TEMP/bin"
          curl -fsSL -o "$RUNNER_TEMP/download" ${url}
          echo "${sha256}  $RUNNER_TEMP/download" | sha256sum -c -
          ${url.endsWith('.tar.gz') ? `tar -xzf "$RUNNER_TEMP/download" -C "$RUNNER_TEMP/bin" ${name}` : `install -m 755 "$RUNNER_TEMP/download" "$RUNNER_TEMP/bin/${name}"`}
          echo "$RUNNER_TEMP/bin" >> "$GITHUB_PATH"
`;
// pp-suite is moved out of the project, so its own lock file is not taken for one of the project's
export const ASIDE = '      - name: Keep pp-suite out of what is looked at\n        run: mv .pp-suite "$RUNNER_TEMP/pp-suite"\n';

export const SECURITY_FILE = `${WORKFLOWS}/pp-security.yml`;

/** The workflow, with the jobs named in `scans`: one for the whole repository, whatever projects it holds. `setup` are the steps that bring it and `ppc`. */
export function securityWorkflow({ setup, scanners, scans = ['secrets', 'dependencies'] }) {
  const jobs = {
    secrets: `  secrets:
    if: github.event_name != 'schedule'
    runs-on: ubuntu-24.04
    steps:
${setup}${ASIDE}${install(scanners.gitleaks, 'gitleaks')}      - name: No new commit carries a secret
        env:
          SINCE: \${{ github.event.pull_request.base.sha || github.event.before }}
          MAIN: origin/\${{ github.event.repository.default_branch }}
        run: ${PPC} secrets --since "$SINCE" --main "$MAIN"
`,
    dependencies: `  dependencies:
    runs-on: ubuntu-24.04
    steps:
${setup}${ASIDE}${install(scanners.osv_scanner, 'osv-scanner')}      - name: Dependencies with a known vulnerability (it warns; a person decides)
        run: |
          ${PPC} dependencies . || echo "::warning title=Dependencies::A known vulnerability, or nobody could look. See the log of this step."
`,
  };
  return `name: pp-security

# Written by ppc init (pp-suite). It is the project's file now: edit it freely, ppc init never overwrites it.
# The dependencies job sends the names and versions of the project's packages to api.osv.dev.
on:
  push:
  pull_request:
  schedule:
    - cron: "17 6 * * 1"

permissions:
  contents: read

jobs:
${scans.map((s) => jobs[s]).join('\n')}`;
}

/**
 * The workflow of one scanner: it writes the report, says what is new, and keeps the report for `ppc findings` to read when a slice closes. It never
 * fails: a finding is proposed, and a person decides it. The names of the files it reads go nowhere; Semgrep asks semgrep.dev for its rules.
 */
export function scannerWorkflow(id, { setup, scanners }) {
  const { run, what } = SCANNERS_CI[id];
  const get = id === 'semgrep' ? `      - name: Install semgrep ${scanners.semgrep.version}\n        run: pipx install semgrep==${scanners.semgrep.version}\n` : install(scanners[id], id);
  return `name: pp-${id}

# Written by ppc init (pp-suite). It is the project's file now: edit it freely, ppc init never overwrites it.
# It looks for ${what}. It only warns: ppc findings reads its report when a slice closes, and a person decides.
on:
  push:
  pull_request:

permissions:
  contents: read

jobs:
  ${id}:
    runs-on: ubuntu-24.04
    steps:
${setup}${ASIDE}${get}      - name: Look (it warns; a person decides)
        env:
          SINCE: \${{ github.event.pull_request.base.sha || github.event.before }}
          MAIN: origin/\${{ github.event.repository.default_branch }}
        run: |
          ${run} || true
          ${PPC} findings --from ${id}.sarif --since "$SINCE" --main "$MAIN" . || echo "::warning title=${id}::Something new was found, or nobody knows. See the log of this step."
      - uses: actions/upload-artifact@v7
        with:
          name: pp-${id}
          path: ${id}.sarif
          if-no-files-found: ignore
          retention-days: 14
`;
}
