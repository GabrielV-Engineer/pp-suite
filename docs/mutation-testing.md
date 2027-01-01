# Mutation testing

Mutation testing changes the production code a little at a time (flips a condition, empties a string,
deletes a block) and runs the tests. A mutant the tests do not notice is behavior nobody verifies. That is
the central claim SDD.PP makes about tests, and code coverage cannot check it: in the demo the tests start
the real server as a child process, so coverage does not see what they execute.

## Who decides, and when it is asked

It is optional, and **only for high-risk slices**: a project with none never hears of it. The first time one is planned, `ppc next` asks once:

| Answer | What happens |
|---|---|
| Yes, at each close | `/pp-audit` measures each high-risk slice before it closes, without asking again |
| Yes, at each close and in the CI | The same, and [the CI repeats it](#in-the-ci) on a clean machine. Offered when the project has a CI on GitHub or GitLab |
| Later | It is asked again when another high-risk slice is planned |
| No | It is not brought up again |

`ppc ask mutation` changes the answer at any time. Turning it off keeps the tool, the command and the scores already recorded. The answer is the
optional [standard](standards.md) `mutation`, a person's: the guard lets it through only from the panel.

It never holds a close up, unless the design sets `budgets.min_mutation_score`: then `ppc finish` measures every work slice, records the score,
and refuses a lower one unless a human records `mutation_override_reason` ([contract](contract-v0.1.md#mutation-gate-optional)). `M01` checks the
recorded value again.

## Setting it up

`ppc` installs nothing. After the yes, Claude Code does what `ppc mutation --setup` says for the languages of the project: the command that
installs the tool, at the version that was tried, the configuration to write, and what git should ignore. Then:

- **`ppc mutation --check`** makes a small real run. It works only if some test noticed some fault: a tool that is set up wrong often reports that
  nothing is ever noticed. Until it works, `ppc next` says so while a high-risk slice is ahead.
- `ppc mutation (--files a,b | --slice SL-NNN)` measures, and prints the score and what no test noticed.

| Language | Tool | Tried with |
|---|---|---|
| JavaScript, TypeScript | [Stryker](https://stryker-mutator.io) 10.3 (Apache-2.0) | The real tool, 2026-12-31: `node --test`, Vitest, and a repository of two packages |
| C# | [Stryker.NET](https://stryker-mutator.io) 5.2 (Apache-2.0) | The real tool, 2026-12-31, on .NET 10: with a solution and without one |
| Go | [Gremlins](https://gremlins.dev) 0.10.2 (Apache-2.0) | The real tool, 2026-12-31 |
| Java, Kotlin | [PIT](https://pitest.org) 1.31 (Apache-2.0) | The real tool, 2026-12-31: Maven and Gradle 9 (Kotlin and Groovy build files), with one module and with two. Android was read and **not tried** |
| Python | [Cosmic Ray](https://github.com/sixty-north/cosmic-ray) 8.10 (MIT) | The real tool, 2026-12-31: pytest, and `bazel test` |
| Rust | [cargo-mutants](https://mutants.rs) 27.1 (MIT) | The real tool, 2026-12-31: a package, and a workspace of two |
| PHP | [Infection](https://infection.github.io) 0.35 (BSD-3-Clause) | The real tool, 2026-12-31: PHP 8.4 with PHPUnit and pcov |
| Ruby | [mutant](https://github.com/mbj/mutant) 0.17 (its own licence) | The real tool, 2026-12-31, in its mode for open source: Ruby 3.4 with RSpec. **For commercial use it is paid**: 30 USD a month or 250 a year for each developer, read that day |
| Swift | [Muter](https://github.com/muter-mutation-testing/muter) (MIT) | The real tool, 2026-12-31: a Swift package on Linux with Swift 6.2, with a commit made after version 17. **Not tried** on macOS or with Xcode |
| C, C++ | [Mull](https://github.com/mull-project/mull) 0.41 (Apache-2.0) | The real tool, 2026-12-31: C++ with CMake and Clang 18, through [a command of your own](#a-command-of-your-own) |

Each file is measured in the package or module it belongs to: the nearest folder with a configuration of Stryker, a solution of .NET, a `go.mod`, a
`pom.xml` or a `build.gradle`. What to know of each tool:

- **C#.** With no solution, `ppc` runs Stryker.NET from each project of code, with the projects of tests that use it. It stops if any test already
  fails; by itself, Stryker.NET goes on while fewer than half do.
- **Go.** Only the tests of the same package count, unless a `.gremlins.yaml` turns on `cross-package`. Gremlins is built with Go 1.27.
- **Java and Kotlin.** The plugin of Gradle takes no options from the command line, so the block that `--setup` gives reads two properties `ppc`
  passes. A module with no tests of its own is not known, even if the tests of another one reach it. In Kotlin, what the compiler adds to data
  classes and properties is not judged; PIT works on the compiled code, so it may still show a fault that is not in the source.
- **Python.** Cosmic Ray writes each fault into the file, so do not edit those files meanwhile ([your files](#your-files)). It runs the whole
  test command for every fault, and tries many for each operation: a command that runs only the tests of that code is much faster.
- **Rust.** Each fault compiles the project again.
- **PHP.** It needs pcov or Xdebug, which say what each test runs.
- **Ruby.** Which of its two uses a project makes, open source or commercial, is a person's to say: `--setup` leaves it blank. It runs only the
  tests that name the class they are of, unless SimpleCov records what each one runs.
- **Swift.** Version 17 of Muter builds only on macOS; for Linux, `--setup` gives a commit made after it. Muter works beside the project, in
  `<project>_mutated`, so that folder must allow it; `ppc` takes away what it leaves there.
- **Bazel.** None of these tools knows it. In JavaScript, TypeScript and Python the tool runs `bazel test` as its command, which `--setup` writes.
  With Stryker that command needs `--test_env=__STRYKER_ACTIVE_MUTANT__`: without it, Bazel repeats the first result and no fault is ever noticed.
  For other languages, register a command.
- **C and C++.** They need a build with Mull's plugin, which `ppc` cannot work out. `--setup` gives a script for CMake, to adapt and register. As any
  registered command, it then measures the whole project, so in a mix of languages it has to take care of the others too.

### A command of your own

For what `ppc` cannot work out: your own build, another language. A person records it with `ppc ask mutation --command "<command>"`, and it takes
the place of the tools above for the whole project. It gets:

- `PP_MUTATION_FILES`: the files to measure, one per line, named from the project.
- `PP_MUTATION_REPORT`: where to write the report, in the common format,
  [mutation-testing-elements](https://github.com/stryker-mutator/mutation-testing-elements). The smallest one is
  `{ "files": { "src/a.lua": { "mutants": [{ "status": "Survived", "mutatorName": "...", "replacement": "...", "location": { "start": { "line": 7 } } }] } } }`.

It may end with any exit code, since many of these tools end badly when a fault was not noticed: the report is what counts. What it prints goes to a
log in git's own folder, because it may hold a secret.

## What the result means

- The score is `(killed + timeout) / (killed + timeout + survived + no coverage)`. Faults that do not compile, or were ignored, are not judged. No
  judged fault means no score (`null`), never 100%.
- **"Not known" is never a score.** A tool that is missing, fails, is stopped after 60 minutes, finds the tests already failing, or leaves a report
  that cannot be read, is named with its reason. With several languages, the score is of what was measured, and the rest is named.
- `untouched` lists the files in which the tool tried no change, such as one with only types.
- `ppc finish` records the score of the last run of the slice if nothing but the project's records changed since.

### Your files

Some tools write each fault into the file itself. So `ppc` keeps a copy of the files in git's own folder while a tool works, and puts back any it
leaves changed, also after Ctrl+C. What such a file held is kept beside, in case somebody edited it meanwhile. If `ppc` itself is killed, the next run
refuses to start and says so, and **`ppc mutation --restore`** puts the files back.

## In the CI

With `close-ci`, `ppc init` writes `.github/workflows/pp-mutation.yml` once; for GitLab it says the lines to add. It first looks for the high-risk
slices that the new commits closed, and without one it ends there. With one, it installs the dependencies, measures the files of that slice only, and
writes in the summary of the run the score, the one recorded at the close, and the faults no test noticed. It warns, and fails only below
`min_mutation_score`. With a pull request per slice it runs there; otherwise when the main branch gets the slice. It needs what the tests need:
if they use a database, add it to the workflow. **Its steps were run by hand in a clean clone; it was not seen on GitHub.**

## First measurement, on the demo (n=1, not a result about the method)

Made with Stryker 9.6.1 and its `command` runner. The tests start the server in a child process, so every fault ran the whole suite.

`ppc mutation --slice SL-002` on `todo-app-m1`, whose tests were written by agents under the red/green
cycle and approved by a person. Duration about 2 minutes.

| File | Score | Detected | Missed |
|---|---|---|---|
| `src/tasks.ts` | 100% | 4 | 0 |
| `src/app.ts` | 75% | 18 | 6 |
| `src/db.ts` | 67% | 20 | 10 |
| `public/app.js` | 0% | 0 | 16 |
| **All four files** | **56.8%** | **42** | **32** |

What the survivors say, and it is useful:

- `public/app.js` is entirely unverified. No test runs browser code (browser tests are a non-goal of this
  blueprint), so every change there goes unnoticed. The slice tests only check that the file is served.
- In `src/db.ts`, nobody checks the migration order, the rollback after a failed migration, or the
  `journal_mode = WAL` and `synchronous = FULL` pragmas. The last two serve QA-001 (durability), but a
  `kill -9` of the process does not expose them: they only matter on power loss, so the existing test cannot
  tell them apart.
- In `src/app.ts`, the text of some error responses.

Not every survivor is a defect: changing the wording of a message may be an equivalent change. A 100% target
would push toward tests that pin down nothing useful. The score is a reviewer's map of what is unverified.

## What it does not show yet

It does not show that the method produces better-tested code than a plain prompt or an instructed-TDD
prompt. That needs the same measure on the other conditions of the [evaluation plan](evaluation-plan.md).
