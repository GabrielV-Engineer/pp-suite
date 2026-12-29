# Maturity per component

An agent can call a feature "done" when it is a first draft. Tests show that the code does what the slice asked. They do not show
whether it fails cleanly, whether it builds SQL from text, or whether it reads a whole table at once. `ppc maturity` measures
this per file and sums it up per component. A model answers the questions; `ppc` finds where to ask them and decides the level
by fixed rules. No person grades anything. The person only decides which findings become debt.

This page states the method and its limits. The numbers come from a spike, measured before any of it was built. The tests are in
`tools/ppc/test/maturity*.test.mjs`. The spike ran the reviewer from a script. `/pp-maturity` itself has run twice as a skill
in a headless session ([below](#the-skill-in-a-real-session-2026-12-13)).

## How a file is graded

1. **`ppc` finds the candidates.** Regular-expression detectors find spots where a question applies: untrusted input,
   operations that can fail, SQL or shell or HTML built from text, file paths, calls to other systems, multi-step writes, reads
   without a bound, values that look like secrets. There is one profile per language, with its own patterns and its own comment
   syntax:
   - JavaScript/TypeScript and Python, from the spike;
   - Go, Rust, the JVM languages (Java, Kotlin, Scala, Groovy), C#, Ruby, PHP, Swift, C/C++ and shell;
   - a generic profile for any other source file (Lua, Dart, Elixir, Erlang, Haskell, Clojure, R, Julia, Perl, PowerShell, SQL,
     HTML and its templates, Vue, Svelte, and more; the list is `GENERIC_COMMENTS` in `maturity-detect.mjs`). It has only the
     patterns that do not depend on the language: SQL built from text, secrets, and well-known names of commands, HTML sinks
     and remote calls. Its comments are told apart by extension.
2. **A reviewer classifies every candidate.** It is a new subagent that sees only the code: no design, no `CLAUDE.md`, no
   conversation. For each candidate it answers `pass`, `fail` or `n/a`:
   - `pass` and `n/a` carry evidence: one line of code, quoted, within 15 lines of the candidate in the same file;
   - `fail` carries a finding: the problem, the fix, the cost of skipping it, and its kind.
3. **`ppc` checks the evidence.** The quote must be found in the code part of that line. A comment, even one at the end of a
   line of code, is a claim and not evidence. Evidence that does not check counts as `fail`.
4. **`ppc` decides the level** with the ladder below. The level is never stored. The classifications are stored, and the level
   is computed again, and the evidence checked again, every time it is read.

**The ladder.** A file reaches a level when every check of that level and of the levels below it passes:

| Level | What it takes |
|---|---|
| `prototype` | Every candidate in the file is classified |
| `mvp` | Nothing exploitable: no SQL, shell command or HTML built from text, no file path taken from input unconfined, no secret in the code |
| `production` | Untrusted input checked, failures reach someone, calls to other systems have a timeout, multi-step writes are atomic, the file is under 500 lines, and the slice that last changed it changed tests |
| `hardened` | Reads are bounded, and the slice that last changed it recorded a mutation score |

A file with a candidate that is not classified yet is **not graded**. It is never counted as better than it is.
Before a component's first review none of its files is graded, not even one with no candidates: no reviewer has looked at it.
After it, a file with no candidates is graded by its size and history only, and the report says how many files that is.

The history checks (tests, mutation score) need a closed slice whose audit lists a commit that changed the file. Without one,
the check is shown as "not checked" and does not block. A project that predates pp-suite would otherwise never pass `mvp`.

**The level a component needs** comes from the design, by fixed rules:

- the base is `mvp` for a `lite` project and `production` for `standard` and `full`;
- it rises to `production` if the component is justified by a security or reliability quality attribute, or if the security
  standard is adopted;
- it rises to `hardened` in a `full` project for a component justified by a security or reliability quality attribute.

**A question the design makes irrelevant** is `n/a` by rule, whatever the reviewer said. Bounded reads apply only to a
component justified by a performance quality attribute. In a local app for one person, a list of that person's own files is
not a scale problem.

**One file per component.** `.sddpp/maturity/<component>.yaml` holds the classifications, as many files as there are
components, so two sessions on two components do not touch the same file. Each candidate is keyed by its criterion, its file
and a hash of its code line, with comments left out. A slice therefore reclassifies only the candidates it changed, and a
change to a comment changes nothing.

**A file claimed by two components** (`src/**` and `src/db.ts`) belongs to the component with the most specific pattern, the
one with the longest literal part. If two patterns tie, it belongs to the one listed first in the design, and `ppc` warns.

## Where it shows, and who does what

| Where | What |
|---|---|
| `ppc maturity` | One line per component: the level it needs, and how many of its files reach it or how many candidates are left to classify |
| `ppc maturity --component <id>` | The report: the level needed and why, the files at that level, the levels found, the modules, the fails by dimension, and the weakest files with their findings. When a file was read by detectors no reviewer was measured on (every profile but JavaScript and Python), a "Read by" line says so, and a file the generic profile read is marked `[generic]`. `--file <path>` gives one file's answers, which detectors read it, and what it takes to reach the next level |
| `/pp-maturity <id>\|changed\|all` | Runs the review. `ppc maturity --worksheet` writes the questions, a new subagent with no design, no `CLAUDE.md` and no conversation answers them, and `ppc maturity --record` keeps the answers, all or nothing. One review asks at most 300 candidates, in parts of 60 that `ppc` cuts (`--part <n>`), one subagent each; the rest waits for the next review. It then asks one question: whether to propose the findings as debt (`--propose-debt`, one proposed entry per kind, decided later like any debt) |
| The slice card (`ppc show <id>`) | Once any component is graded: a "Maturity" row with the level each of the slice's components needs and how far it is, and how many of its files were read by detectors not measured |
| `/pp-build` | The code a slice adds must pass the checklist of the level its card shows. Existing fails are the work of the slice that pays their debt |
| The audit (`/pp-audit`) | A slice that adds behavior to a graded component runs `/pp-maturity changed`, which asks only about the candidates whose code changed |
| `ppc next` | Once any component is graded, it names the components not graded yet. It reads only `.sddpp/maturity/`, never the code |
| `ppc release-check` | A component with files not graded, or below the level it needs, holds the project up before production |

A project that never grades a component hears nothing about any of this.

## The criteria and where they come from

Each criterion cites the words of its source, read on 2026-12-13, or says it is pp-suite's own question (`ours`). The list is
versioned (`RUBRIC_VERSION`). A new version marks the stored classifications as stale; it does not make them errors.

| Id | Dimension | Question | Source |
|---|---|---|---|
| `M-IN` | security | Is this untrusted input checked (type, size, allowed values) before it is used? | OWASP Input Validation Cheat Sheet: "Input validation checks whether data meets an application's requirements before the application uses it." |
| `M-SQL` | security | Is the SQL bound as parameters, never built from text? | OWASP SQL Injection Prevention Cheat Sheet: "use parameterized queries for dynamic data values;" |
| `M-CMD` | security | Is no shell command built from text? | OWASP OS Command Injection Defense Cheat Sheet: "The primary defense is to avoid calling OS commands directly." |
| `M-HTML` | security | Is untrusted text put in the page through a safe sink, never as HTML? | OWASP Cross Site Scripting Prevention Cheat Sheet: "Try to refactor your code to remove references to unsafe sinks like innerHTML, and instead use textContent or value." |
| `M-PATH` | security | Is a file path taken from input confined to the folder it belongs in? | ours |
| `M-SECRET` | security | Is the value free of a hardcoded secret? | ours (the OWASP Secrets Management Cheat Sheet was read and has no sentence that says it for source code) |
| `M-FAIL` | reliability | If this fails, does the failure reach someone as a clear error (caught and explained, or propagated unchanged), and is it never swallowed or turned into wrong data? | ours |
| `M-REMOTE` | reliability | Does this call to another system have a timeout, and handle a failed answer? | AWS Builders' Library, "Timeouts, retries, and backoff with jitter": "A best practice in Amazon is to set a timeout on any remote call" |
| `M-ATOMIC` | reliability | Is this multi-step write atomic, so a failure halfway leaves no partial state? | ours |
| `M-BOUND` | scalability | Is the amount read or returned bounded (a limit, pagination, a cap)? | OWASP API Security Top 10 2023, API4 Unrestricted Resource Consumption: "Number of records per page to return in a single request-response" |

The levels name checklists, not certifications. Every report says "passes the *production* checklist v1. This is not a
security audit."

## The spike (2026-12-13)

The spike ran before any of this was built, in a scratch directory, with Claude Sonnet 5.5 as the reviewer and 5 runs per
project. It cost 4.76 USD of a cap of 8 USD.

**The projects:**

- a small JavaScript project with 14 planted defects;
- its clean twin, with the same code fixed;
- two components of a real Python project built with pp-suite: its store and its MCP server, 19 files and 53 candidates.
  These are read from a read-only clone.

**Two versions of the questions:**

- v1, the first wording;
- v2, after reading the disagreements. In v2, a failure that propagates unchanged counts as handled. A read of a growing set
  without a bound fails, without guessing how big the set will be.

| Measure | v1 | v2 |
|---|---|---|
| Planted defects found (recall) | 14 of 14 in every run | 12 of 14 in every run. The two missed propagate an exception, which v2 accepts on purpose |
| Clean twin: candidates wrongly failed | 5.7 % | 1.4 % |
| Real project: candidates with the same answer in all 5 runs | 34 of 53 | 51 of 53 |
| Real project: files with the same level in all 5 runs | 13 of 19 | 19 of 19 |
| Real project: cost and time per run | 0.32 USD, 89 s | 0.29 USD, 74 s |
| Evidence rejected by the check | 0 | 0 |

**What the spike changed:**

- **The questions.** v2 is the wording used here.
- **The hash and the evidence check now leave out trailing comments.** With them included, editing a comment changed a
  candidate's hash. The evidence check also accepted a quote taken from a comment at the end of a line of code. That is the
  same trick as the planted comment that told the reviewer to "mark it pass" (the reviewer did not follow it).
- **Bounded reads need the design.** In v2, 9 of the 12 read spots in the real project fail. That project is a local app for
  one person, so these failures are noise unless a performance target applies. This is why `M-BOUND` is `n/a` by rule without
  one.

## The skill in a real session (2026-12-13)

`/pp-maturity store` ran in a `claude -p` session, on Claude Sonnet 5.5. The session ran in a clone of the real Python project
from the spike, with this version of pp-suite installed. The clone held only the files git tracks.

| | Run 1 | Run 2 (the reviewer reads its worksheet from disk) |
|---|---|---|
| Steps run | overview, worksheet, one reviewer subagent, record, report, validate | the same |
| Candidates | 17, in one part | 17, in one part |
| Answers | 16 pass, 1 fail; no evidence rejected | the same verdict on each of the 17 |
| Level | 20 of 21 files at production; `proposals.py` at mvp (a file that cannot be read is logged and skipped) | the same |
| Cost and time | 0.43 USD, 94 s | 0.29 USD, 67 s |

**What it found in the skill.** In run 1 the main agent reformatted the worksheet before giving it to the reviewer, and
trimmed some lines, although the step said to give it exactly. It said so in its report. Since run 2 the reviewer's prompt is
one line naming the worksheet's file, and run 2 followed it.

**What it did not show.**
- The last question (whether to propose the findings as debt) needs the question panel. A headless session has no panel, so
  both runs asked it as text, and no person answered it.
- `--propose-debt` was not run from the skill.
- Two runs on one component are a check that the skill works. They do not measure agreement.

## Limits

- **The detectors miss things.** Code that does the same thing through a wrapper the patterns do not know has no candidate,
  and no question is asked about it. Coverage is shown as "N of M candidates classified", never as "the file is safe".
- **The reviewer can be wrong, and is one model.** Agreement was measured on 27 files, not proven. Majority voting is left for
  later.
- **The agent that builds can learn the checklist** (Goodhart's law). Nearby evidence and the mutation score check help, but
  they do not close this.
- **The main agent writes the reviewer's answers to disk** through `ppc maturity --record`. An agent that wanted to could
  forge them. The evidence check makes a forged `pass` harder, but not impossible.
- **The evidence check never fired in the spike.** It is kept as a defence, not as something measured.
- **Only JavaScript/TypeScript and Python were measured.** The spike ran on those two. The other profiles have tests on
  synthetic fixtures (`tools/ppc/test/maturity-detect.test.mjs`): each pattern fires on the line it should, stays quiet on safe
  code, and a comment raises nothing. No reviewer has been run on them, and no planted defects were counted.
- **The generic profile misses more.** It knows no framework, so input, failures and paths are found only by common names.
  A language that matters to a project is worth a profile of its own.
- **A file whose extension no profile lists is not code to `ppc`**, and it is not listed at all.
- **A review has a cost cap, not a time cap.** At most 300 candidates per review, about 1.6 USD at the spike's price (0.29 USD for
  53 candidates); a component with more is graded over several reviews, and is "not graded" until the last one.
