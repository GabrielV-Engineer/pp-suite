// Mull, for C and C++: https://github.com/mull-project/mull. It needs the program built by Clang with its plugin, and how a project is built
// cannot be worked out from its files. So ppc never runs it by itself: the project registers a command, and `setup` gives a script for it.

const VERSION = '0.41.0';
const SCRIPT = `#!/usr/bin/env bash
# Mutation testing with Mull, for \`ppc mutation\`. It builds the tests with Mull's plugin in a folder of their own, runs each
# program of tests, and joins the reports. Change the two lines marked below to those of this project.
set -euo pipefail
llvm=18
build="$(mktemp -d)"
trap 'rm -rf "$build"' EXIT
export MULL_CONFIG="$build/mull.yml" LLVM_PROFILE_FILE="$build/%p.profraw"
{ echo "includePaths:"; while read -r file; do echo "  - \\".*/$file\\""; done <<< "$PP_MUTATION_FILES"; } > "$MULL_CONFIG"
CC=clang-$llvm CXX=clang++-$llvm cmake -S . -B "$build/out" -DCMAKE_BUILD_TYPE=Debug \\
  -DCMAKE_C_FLAGS="-O0 -g -grecord-command-line -fprofile-instr-generate -fcoverage-mapping -fpass-plugin=/usr/lib/mull-ir-frontend-$llvm" \\
  -DCMAKE_CXX_FLAGS="-O0 -g -grecord-command-line -fprofile-instr-generate -fcoverage-mapping -fpass-plugin=/usr/lib/mull-ir-frontend-$llvm" # <- how it is built
cmake --build "$build/out" --parallel 2
mkdir "$build/reports"
for tests in "$build"/out/*_test; do # <- the programs that run the tests
  "$tests" > /dev/null || { echo "the tests already fail: $tests"; exit 1; }
  mull-runner-$llvm --allow-surviving --include-not-covered --reporters Elements --report-dir "$build/reports" --report-name "$(basename "$tests")" "$tests"
done
python3 - "$build/reports" "$PP_MUTATION_REPORT" <<'PY'
import glob, json, sys
# a fault one program of tests notices is noticed, whatever the others say
rank = {"Killed": 3, "Timeout": 2, "Survived": 1, "NoCoverage": 0}
files = {}
for path in glob.glob(sys.argv[1] + "/*.json"):
    for name, data in json.load(open(path))["files"].items():
        seen = files.setdefault(name, {})
        for m in data["mutants"]:
            key = (m["mutatorName"], json.dumps(m["location"], sort_keys=True))
            if key not in seen or rank.get(m["status"], -1) > rank.get(seen[key]["status"], -1):
                seen[key] = m
json.dump({"files": {name: {"mutants": list(m.values())} for name, m in files.items()}}, open(sys.argv[2], "w"))
PY
`;

export default {
  id: 'mull',
  name: 'Mull',
  version: VERSION,
  licence: 'Apache-2.0',
  home: 'https://github.com/mull-project/mull',
  languages: ['C', 'C++'],
  extensions: ['.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp'],
  place: () => '',
  ready: () => 'C and C++ are measured with a command of the project, because each one is built in its own way: Mull is the tool, and ppc ask mutation --command registers it',
  run() {
    throw new Error('it runs only through the command of the project');
  },
  setup: () => ({
    install: [],
    write: [{ path: 'scripts/mutation.sh', content: SCRIPT }],
    notes: [
      `install Clang, and from https://github.com/mull-project/mull/releases/tag/${VERSION} two packages: Mull-${VERSION} and the one of the same version of LLVM (Mull-18-${VERSION} for clang-18). There are for Debian, Ubuntu, Red Hat and macOS`,
      'then a person registers it: ppc ask mutation --command "bash scripts/mutation.sh"',
    ],
  }),
};
