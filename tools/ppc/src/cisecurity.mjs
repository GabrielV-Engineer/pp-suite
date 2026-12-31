// The workflow that looks for secrets and vulnerable dependencies on every push (docs/standards.md, "Secrets and dependencies"). It runs the same
// `ppc` commands a person runs, and not the scanners alone: Gitleaks by itself says that all is well when git fails.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const WORKFLOWS = '.github/workflows';
const LOOKS = { secrets: /gitleaks|trufflehog|ppc(\.mjs"?)? secrets/i, dependencies: /osv-scanner|trivy|(npm|pnpm|yarn|pip-|cargo )audit|audit-ci|dependency-review|ppc(\.mjs"?)? dependencies/i };
const PPC = 'node "$RUNNER_TEMP/pp-suite/tools/ppc/bin/ppc.mjs"';

/** Which of the two nobody does in the CI. What the project already has counts, with whatever tool. */
export function missingScans(top, host) {
  const dir = join(top, WORKFLOWS);
  const files = host === 'gitlab' ? [join(top, '.gitlab-ci.yml')] : existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => join(dir, f)) : [];
  const text = files.filter((f) => existsSync(f)).map((f) => readFileSync(f, 'utf8').replace(/^\s*#.*$/gm, '')).join('\n');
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
const ASIDE = '      - name: Keep pp-suite out of what is looked at\n        run: mv .pp-suite "$RUNNER_TEMP/pp-suite"\n';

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
