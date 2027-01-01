# Standards: security, observability, git, CI, experience and code review, decided per project

Status: **built, not yet tried on a real project** (2026-11-19). What exists, with tests: the file `.sddpp/standards.yaml`
and its schema, rules `S01` to `S03`, `ppc standards`, `ppc decide-standard` (human-only through the guard), the panel
questions (`ppc show` / `ppc ask`), the step in `ppc next`, the line in the constitution, the row on the slice card, and the
`/pp-standards` command. Not measured: whether projects decided this way end up safer or easier to run.

## The problem it solves

In the first real project ([report](first-real-project-report.md)) nothing asked about security, observability, branches,
pull requests or CI. They could only come in if The Architect's interview proposed them or the person brought them up.
Neither happened. pp-suite protects what enters the design well, but had no step that asked about what did not.

Projects also differ here. A local app for one person needs neither CI nor metrics. A team service needs both. Teams
branch, review and merge in different ways. So pp-suite does not prescribe an answer. It makes sure the question is
asked, the answer is recorded, and the rest of the flow reads it.

## What it is

Six standards every project is asked about, and two optional ones, `production` and `mutation`. A fixed list:

| Standard | Kind | Choices |
|---|---|---|
| `security` | product | `basic`, `strict`, `custom` |
| `observability` | product | `errors`, `logs-metrics`, `custom` |
| `git` | way of working | `trunk`, `branch-per-slice`, `branch-per-slice-pr`, `branch-per-slice-squash`, `custom` (see [Git](#git-branches-merges-and-squashes)) |
| `ci` | way of working | `local`, `github`, `gitlab`, `custom` |
| `experience` | product | `glance`, `review`, `external`, `custom` (see [Experience](#experience-the-fifth-standard)) |
| `code-review` | way of working | `none`, `light`, `full`, `custom` (see [Code review](#code-review-the-sixth-standard)) |
| `production` | optional | `platform`, `on-approval`, `custom` (see [Production](#production-the-optional-standard)) |
| `mutation` | optional | `close`, `close-ci` (see [mutation testing](mutation-testing.md)) |

`ppc standards` prints what each choice means. Each standard gets one of three answers, all valid:

- **adopt**, with a choice. `custom` takes free text (`--details`), for a team that has its own rule or tool.
- **later**, with a trigger that asks again: `git_remote` (the repository gets a remote), `ci_config` (a `.github/workflows`
  or `.gitlab-ci.yml` appears), or `backend_component`, `database_component` or `infra_component` (the design gets a
  component of that kind). `mutation` has its own, `high_risk_slice` (another high-risk slice is planned).
- **not needed**, with a reason. Only for the product standards and the optional ones: every project uses git and runs its checks somewhere.

Undecided is a warning, never an error. "Later" is always one click away, so deciding never holds the work up.

## Recommendations, from the project's own facts

Each standard comes with a recommended answer and the reason for it, computed from the design and the repository:

| Standard | Recommended | Why |
|---|---|---|
| security | `basic` if the design has a backend or a database component; otherwise not needed | data crosses a boundary or is stored |
| observability | `errors` if it has a backend or an infra component; otherwise not needed | something runs that can fail where nobody sees it |
| git | `branch-per-slice` with a remote; `trunk` without one | once others read the history, the main branch should read one line per slice; alone, `trunk` is the simplest |
| ci | `github` or `gitlab` from the remote's host; `local` for a remote elsewhere; `later` (trigger `git_remote`) with no remote | CI needs a remote, and runs on the platform that hosts it |
| experience | `review` with a frontend component; `glance` with a backend or a library; not needed when no component is one a person uses | people meet a frontend on screens, where the whole matters; a backend or a library is met through its API, output and errors. Never `external`: that is the person's decision |

`ppc decide-standard --accept-recommended` takes them all in one answer.

## When it asks

- **Before planning.** Once the additions are decided and the cuts applied, `ppc next` puts the standards to the person
  before `/pp-plan`. The slices are then planned knowing them.
- **In the middle of a project.** An undecided standard, or a `later` one whose trigger has fired (rule `S02`), appears
  under "Also waiting for a person" in `ppc next`. It does not stop the slice in progress.
- **Whenever the person wants.** `/pp-standards`, or `ppc ask <standard>`, changes one. The previous decision moves to
  `history`, so a change never erases why it was decided before.

## Who reads each decision

A decision nobody reads is decoration. These are the readers:

| Reader | What it does with the standards |
|---|---|
| The constitution (`CLAUDE.md`) | One line lists the adopted standards, so every session and every build knows them |
| The slice card (`ppc show SL-…`) | A row with the standards that apply to that slice's components: security on backend and database, observability on backend and infra, and git when it is not `trunk` |
| `/pp-build` | Follows them |
| `ppc start`, `ppc finish` | With a branch per slice, print the command that creates `slice/<id>` and how it comes back to the main branch |
| `/pp-audit` | Says whether the slice met each standard that applies to it. What it skipped becomes debt (`kind: security`, for example) |
| `/pp-plan` | A standard that needs setup work (a CI workflow, logging) gets its own slice |
| Rule `S03` | An adopted product standard needs a quality attribute in the design (`security`, or `operability` for observability). If there is none, the warning says to open a change request, so the design, and not only this file, carries it |

## The file

`.sddpp/standards.yaml`, written only by `ppc decide-standard`. The guard keeps the decision fields human-only.

```yaml
standards:
  - id: security
    decision: adopt          # pending | adopt | later | not_needed
    choice: basic            # adopt: one of the standard's choices
    decided_by: example-owner
    decided_on: 2026-11-19
  - id: ci
    decision: later
    trigger: git_remote      # later: what asks again
    decided_by: example-owner
    decided_on: 2026-11-19
    history:                 # earlier decisions, newest last
      - { decision: adopt, choice: local, decided_by: example-owner, decided_on: 2026-11-02 }
```

## Rules

| Rule | Severity | Fires when |
|---|---|---|
| `S01` | warning | There is no standards file, or a standard is missing or `pending` |
| `S02` | warning | A standard decided `later` has a trigger that has now happened |
| `S03` | warning | `security`, `observability` or `experience` is adopted and the design has no quality attribute of that kind (`security`, `operability`, `usability`) |

A standard listed twice is `T12`, like any other duplicated id.

## Decisions

- **2026-11-19: the name is `/pp-standards`** (the owner chose it over `/pp-agreements` and `/pp-baseline`).
- **2026-11-19: recommendations from the project's facts, not profiles.** The proposal had profiles ("solo-local",
  "solo-deployed", "team") that filled in defaults. A profile guesses what the design already says (is there a backend,
  an infra component, a remote), and two sources of defaults would disagree. What a profile adds that the facts cannot
  tell (one person or a team) shows up in the git question. A reusable team profile stays possible later.
- **2026-12-31: profiles come back for `/pp-settings`, on top of the recommendations** ([plan](settings-plan.md)). The owner chose
  Light, Basic and Strict. Basic is what this document recommends, and the other two start from it, so there is still one source of defaults.
- **2026-11-19: the constitution names a custom standard without quoting it.** The block is loaded into every session and
  a test keeps it under 2,000 characters; the longest choices of all the standards fill most of the margin. The person's
  words stay in the file, on the slice card and in `ppc standards`.
- **2026-11-19: the file lives in `.sddpp/`, not `.architect/`.** Branches and CI are how the work is done, not what is
  built, so changing them should not need a change request. Security and observability do touch the product, which is
  why `S03` sends them into the design through a change request.

## What it cannot do

- It cannot tell whether a slice really met a standard. The audit says so, and a person reads it.
- `ppc` does not create branches, merge, push or open pull requests: it prints the command. `/pp-audit` merges the closed slice
  locally with `branch-per-slice`; pushing and pull requests wait for the person to ask. Setting up a pipeline is planned work (`/pp-plan`); for
  the CI standard `ppc` writes only the workflow (below).
- `check-git` does not read the git standard: it does not warn before a squash, only after it (`C01`).

## Git: branches, merges and squashes

Added 2026-12-28. In the first real project 344 of 520 commits held no code (66 %), and 256 of those came right after another that held none
either. The records are worth keeping; what gets in the way is reading past them. Four answers:

| Answer | What it does |
|---|---|
| **A branch per slice, merged with a merge commit** | `git log --first-parent` on the main branch reads one line per slice, and every commit stays. A fast-forward would put them all on the main branch |
| **One commit for the records of a slice** | Approvals, the start, the audit and the debt decided stay in the working tree until `chore(SL-…): close slice`. A design change keeps a commit of its own, which `C14` reads |
| **Collapsed files in a pull request** | `ppc init` writes a block in `.gitattributes` for what pp-suite copies or generates (`.specify/`, its skills, the map, the prompts). Slices, debt, change requests, the design and the guard stay open: those are to be read |
| **`branch-per-slice-squash`** | For a team that squashes. The audit names commits a squash leaves out, so `ppc finish` keeps them under `refs/pp/<slice>`; pushed, they are found by any clone that fetches them |

A plain clone does not bring `refs/pp`: `git fetch origin 'refs/pp/*:refs/pp/*'` does, and the CI workflows `ppc init` writes run it. A workflow
written before that is never overwritten; `ppc next` says what to add. For a slice squashed or rebased under another choice, `ppc keep <slice>`
writes the ref in a clone that still has the commits.

**The price of one commit for the records:** until the slice closes, an approval exists only in that working tree. If it is lost, the person
approves again.

**What was checked.** On copies of the first real project, one closed slice: merged with a merge commit, `check-git` gives 0 errors in a fresh
clone; squashed, 10 (`C01`), and 0 once `refs/pp` is pushed and fetched. **Not seen:** `refs/pp` on GitHub or GitLab themselves (a local bare
repository stood in for them), the collapsed files in a real pull request, and whether an agent keeps to one commit for the records in a real
session.

### A pull request per slice

Added 2026-12-30, from the [operations pilot](operations.md). With `branch-per-slice-pr`, `/pp-pr` opens the pull request **as a draft before
the slice closes**: it waits for CI, fixes what is red in the code (three tries, never the test), and only then the slice is closed, so
those fixes are in the audit. After the close it puts the audit in the description and asks you whether to merge. If the session ends
in the middle, `/pp` goes back to it: the audit runs `/pp-pr` again, and `ppc next` names it while a closed slice's branch is checked out.

Choosing this answer is what lets the agent push the slice's branch and open the draft without asking each time. Merging is always yours.

It needs `gh` on GitHub or `glab` on GitLab, and works while a session is open. Claude Code's `/steward` cannot take its place: it
does not start in a project with the guard's hook. Seen in
[real sessions of the pilot](operations.md#pp-pr-in-real-sessions). **Not seen:** the merge question in the panel, a conflict, comments from
other people, and GitLab.

## Secrets and dependencies

Two commands use scanners that are yours to install; pp-suite installs none on your machine. A scanner that is missing or fails gives **"not known"**,
never "nothing found".

| | `ppc secrets` ([Gitleaks](https://github.com/gitleaks/gitleaks)) | `ppc dependencies` ([OSV-Scanner](https://github.com/google/osv-scanner)) |
|---|---|---|
| Looks at | The commits no remote has, and not only the files as they are now: a secret deleted in a later commit is still in the history | What the lock files name |
| Before a push | A git hook, `pre-push`, that `ppc init --apply` writes in this clone. A finding stops the push. Without Gitleaks the push goes on with a warning | — |
| In the CI (`github`) | `pp-security.yml`, which `ppc init --apply` writes once. A finding in the new commits fails it | The same file, on each push and each week. It warns and does not fail |
| Before a deploy | — | `/pp-release` runs it and tells the person, who decides |
| Leaves this machine | Nothing | The names and versions of the packages go to `api.osv.dev`, private ones too |

- **What was found is never shown**, only the file, the line, the rule and the commit.
- **When it is not a secret**, a person says so in the panel (`ppc ask secret`). `ppc allow-secret` records it in `.gitleaksignore` with the name, the date and the
  reason. The guard refuses the agent that file, `.gitleaks.toml` and `osv-scanner.toml`, and `git push --no-verify`. A `gitleaks:allow` comment in the code
  does not count.
- **`ppc` and not Gitleaks alone:** Gitleaks 8.30.1 says "no leaks found" and ends with 0 when git fails, and by default does not see what was written while a merge was
  resolved. Both were seen on 2026-12-31. `ppc` asks git first, and passes `--remerge-diff`, which needs git 2.35.
- **Projects with their own check:** `ppc init` adds only what no workflow does. Dependabot and Renovate count for the dependencies. A `pre-push` hook of your own is not
  touched: `ppc init` says the line to add. On GitLab it says the lines to add.
- **Limits.** A git hook is not shared: each clone runs `ppc init --apply`. Gitleaks knows patterns, so an ordinary password can pass. In the CI, "new" means
  after the last push, so a secret from before is not reported; `ppc secrets --since none` looks at the whole history of the branch.

Seen on 2026-12-31 with the real scanners: 407 commits took 3.5 s, and the commands of the workflow, run by hand in a clone, failed on a new secret and
warned on an old `lodash`.

## What a scanner finds

`ppc findings [<slice>] --from <report.sarif>` reads the report of any scanner that writes [SARIF](https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html).
No model is asked. `/pp-audit` puts what is new to the person, and `--propose-debt` writes what they pick as proposed debt.

| Scanner | Looks at | Runs in the CI (`github`) |
|---|---|---|
| [Trivy](https://github.com/aquasecurity/trivy) | Dockerfiles, Terraform and Kubernetes in files (`trivy config`). Not the packages inside an image, nor a compose file | `ppc init --apply` writes `pp-trivy.yml` when the repository has any |
| [Semgrep](https://github.com/semgrep/semgrep) | The project's own code, with the rules `p/default` | `ppc init --apply` writes `pp-semgrep.yml` once a person turned it on (`ppc ask security --code-scanner semgrep`) |

- **They warn and never fail.** Each keeps its report 14 days as an artifact (`pp-trivy`, `pp-semgrep`). On GitLab `ppc init` says the lines to add.
- **New** is a line that a commit of the slice wrote, or one after `--since`. A fault that the slice caused on a line it did not touch counts as from
  before: it is counted in the output, not proposed as new.
- **One debt entry per rule and component**, with its places. What was there before is one entry per scanner and component, written once. A finding is known again by
  its rule, its file and the text of its line, so it is not proposed twice when the code moves. Semgrep's own fingerprint is not used: without an account it is the
  same words for every finding.
- **"Not known"** (exit 3) when the report is missing, cannot be read, or says that the scanner failed. Semgrep 1.190.0 with rules it cannot load writes a
  successful run with no result, and the error only in its notifications (seen 2026-12-31); `ppc` reads them.
- **What is left out:** the message and the code of a finding, since both may carry a secret. The text kept is the rule's own.
- **What leaves the machine:** Trivy gets its rules and Semgrep gets its own from the internet; the code is not sent (`--metrics=off`). Semgrep's rules have
  [a licence of their own](https://github.com/semgrep/semgrep-rules), and are not pinned: the same code may give another result another day.

Seen on 2026-12-31 with the real Trivy 0.77.0 and Semgrep 1.190.0, on a small project made for it: 10 and 5 findings, read and placed.

## Before a command that destroys

When the project's files show Terraform, Docker, Kubernetes or a cloud (AWS, Google Cloud, Azure, Oracle), `ppc init --apply` adds `ask` rules to
`.claude/settings.json` for the commands that delete (`terraform destroy`, `kubectl delete`, `docker volume rm`...). Claude Code then asks the person before it runs one, in auto
mode too ([its documentation](https://code.claude.com/docs/en/permissions): "still prompts you [...] even in auto mode"). A tool that already has one of the rules, wherever you put
it, is left as it is. They help and are not a barrier: a script that runs the same command is not seen. What does stop it is an account that cannot delete, which
`/pp-release` advises. The rules were tested as text; the question itself was not seen in a session.

## Not built yet

- Seeing `pp-security.yml`, `pp-trivy.yml` and `pp-semgrep.yml` run on GitHub: their commands ran by hand only.

- Running the GitLab pipeline on GitLab. `ppc init` writes the workflow once, `.github/workflows/pp.yml` for `github` and
  `.gitlab-ci.yml` for `gitlab`: `ppc validate .` (errors fail it, warnings are only shown) and `ppc check-git .` on every push, with pp-suite at the commit
  named in `.sddpp/ppc-version`. It never overwrites a workflow that exists. When none that runs `ppc` is there, `ppc next` and the session start
  say so. The GitHub one ran on GitHub on 2026-12-28, in a private copy of the example project: it passed on a clean branch and failed on
  a branch that changed the blueprint without a decision (`C14`). It read the commit from the workflow itself then, not from
  `.sddpp/ppc-version`. The GitLab one has not run on GitLab; its commands were run by hand.
- Seeing the tests workflow run on GitHub. When a person has recorded the command that runs all the tests (`ppc ask test`) and no workflow
  runs tests, `ppc init --apply` writes `.github/workflows/pp-tests.yml` once: it installs the dependencies and runs that command on every push.
  It sets up Node, and `uv`, `poetry`, `pnpm`, `yarn` or `bun` when the commands use them; a database or a version of another language is for
  the project to add. "Runs tests" is read from the words of the workflow files, so a job that only names tests counts too. On GitLab nothing is written: `ppc init` says the lines to add.
- Making a merge wait for the check: a person turns that on in the host's settings (`ppc init` says where), and `ppc` cannot see it.
- `check-git` reading the git standard (branch names, a warning before a squash).
- A team profile file reused across projects.

## Experience: the fifth standard

Added 2026-11-20. The first four ask how the code is protected, run and shipped. Nothing asked whether what was built is good
to use: whether it looks dated, feels slow, or confuses whoever meets it. The tests cannot say, and a design approved as a
mockup says nothing about the app as built. This standard asks how much of that judgment the project wants, and records it.

It is not a quality tool. It records what the person decided and makes the flow read it, like the other four.

| Choice | Adds |
|---|---|
| `glance` | After a slice, a person looks at what a user would meet. Never holds the slice up |
| `review` | Glance, plus a review of the whole against a short rubric when a capability is complete or when asked; the person decides which findings become debt of kind `experience` |
| `external` | Review, plus a guide for someone other than the builder to try it. No count of people, no cost and no team size is assumed; skipping it is recorded and blocks nothing |

Decided with the owner (2026-11-20): any surface a person uses counts (screens, command output, API errors, documentation);
a fresh agent session applies the rubric and the person decides; the companion mode (`guide`, `explain` or `delegate`) is
asked at every review, with a recommendation; tools the agent may install are authorized once in the standard, and a tool outside
the list is asked about (use once, add to the list, or no); measuring uses a command the project declares, as `app.check` does.

### The glance (level 1)

When `experience` is `glance`, `review` or `external`, a closed slice that a person meets (it touches a frontend, a backend or a
library) waits for a glance. `custom`, `later` and `not needed` are the person's own way and are not nudged.

| Piece | What it does |
|---|---|
| `closed_on` | `ppc finish` writes the day a slice closed. Only slices closed on or after the day the standard was decided wait for a glance; earlier ones were built under other terms, and a project with 30 closed slices does not get 30 reminders |
| `ppc show SL-…` | On a closed slice nobody has looked at, a **Look at** list written from the slice: its screens against the approved mockups, what it was checked by (try those), the quality targets it names, the captures and console errors the audit saved. The same text every time. A criterion marked `audience: system` (CI, the build: nobody who uses the thing could see it) is left out, and a line says which; without the field a criterion is shown, because pp-suite does not guess from the words |
| `ppc ask SL-…` | Looked, will not look, or not yet. The first two end with the exact command |
| `ppc glance SL-… [--skip]` | Records `glanced_by` and `glanced_on` (and `glance_skipped`) in the slice. Human-only: the guard asks the person, and refuses the three fields written by hand |
| `ppc next` | The slice is counted in one line, with everything else that waits for the person's look and holds nothing up (reviews of the whole, outside tests, tool roles): "11 things wait for your look (8 glances, 2 reviews, 1 tool decision)". It is never the next step of the work. In `--json` they are in `inbox`, not in `waiting` |
| `ppc inbox` | That list, oldest first, each with how long it has waited and where to read it (`ppc show …`) |
| `ppc ask inbox` | Up to four of them in one question panel, oldest first, each with the options of its own question; `remaining` says how many are left. A tool role is not in it: `/pp-tools` proposes first |

It cannot tell whether the person really looked: `glanced_by` is a name, not a signature, like every approval here.

The inbox was found in the first real project: six slices were glanced at as they closed (SL-041 to SL-046); from SL-047 on, none
was, and by 2026-11-23 eight glances and two reviews stood beside the work, one line each, every one saying it held nothing up.
Whether the one-line count gets them answered is not measured yet.

### The review of the whole (level 2)

When `experience` is `review` or `external`, a capability whose every live slice is closed is due a review of the whole, and the
person can ask for one of the whole project at any time (`ppc ask review`). Only a capability whose last slice closed on or
after the day the standard was decided is due one, and one that was reviewed is not due again.

| Piece | What it does |
|---|---|
| `ppc rubric [surface]` | The criteria, for four surfaces: screens, an API or a library, a command line, documentation. Each cites its source with the words the source uses and the day the page was read, or says it is **pp-suite's own question**. Where a user-interface heuristic is read as a rule for an API's errors, it says **"Changed by pp-suite"**. Sources read on 2026-11-20: Nielsen Norman Group's ten usability heuristics, WCAG 2.2 criterion 1.4.3 and the Command Line Interface Guidelines (clig.dev; only the first part of that page was read) |
| `ppc show CAP-…` / `ppc ask CAP-…` | The card and the panel question: how the review is done. The mode the person chose last comes first, so repeating it is one click; with none yet, `explain` |
| `ppc review CAP-… \| --project --mode …` | Human-only. Writes `.sddpp/reviews/RV-NNN-*.md`: the mode and who chose it, the surfaces (from the components of the closed slices; `--surface cli,docs` adds the two no component says), the rubric and an empty list of answers. Refuses when nothing is closed or one is already open for the same scope |
| `/pp-experience` | A fresh agent session answers the rubric criterion by criterion in that mode: `guide` (the person is told what to try; nothing is run), `explain` (it says what it will do, then does it), `delegate` (a fresh subagent inspects and answers, reading and running only what the person authorized, and it installs nothing; the agent checks its main findings in the code before any becomes debt). Carrying it out and closing the file are the agent's step; the person decides on each finding |
| `ppc next` | A complete capability waits for the person, and an open review is the agent's turn. Neither is ever the next step of the work |
| Rules `R01`, `R02` | A review of a capability the design does not have; a finding that is not in the debt register or does not name the review as its origin |

**A finding is a proposed debt entry** (kind `experience`, origin `review`), and the person decides on it with the flow that
already exists (`ppc approve DEBT-…`: pay it, live with it, or drop it with a reason). A new command to decide findings would
repeat that. A dropped entry is a finding the person dismissed, with its reason.

What it cannot do: tell whether a finding is right, or whether the agent really looked. A criterion the agent could not check is
written `not checked: <why>`, and it is told never to write `ok` for it; nothing verifies that it obeyed.

### The outside test (level 3)

When `experience` is `external`, a review that is closed waits for someone other than the builder to try what it covered. **No
number of people, no team and no cost is assumed**: the person decides who (a colleague, a user, themself after some time away) and
whether it happens at all. Skipping it is recorded and **never holds anything up**.

| Piece | What it does |
|---|---|
| `ppc guide RV-…` | The guide, the same text every time: what to ask them to do (the acceptance criteria of the closed slices), what to watch for (where they hesitate, what does nothing, what they misread, plus one line for each surface), and that the builder explains nothing while they try |
| `ppc show RV-…` / `ppc ask RV-…` | The card with the guide, and the panel question: someone tried it, I will not do this one, or not yet |
| `ppc outside RV-… [--skip] [--note <text>]` | Human-only; the guard asks the person and refuses the fields written by hand. Records `outside_by` and `outside_on` (and `outside_skipped`, and the note: who tried it and how it went, or why not) in the review file. Only a closed review can have one |
| `ppc next` | A closed review waits under "Also waiting for a person". Only reviews closed on or after the day the standard was decided; a skipped one is asked again only when another review closes, since each review has its own record |

It cannot tell whether anyone really tried it: `outside_by` is a name, not a signature. The tools that would help (a screen recording,
a way to take notes) are for the agent to **suggest, as its own suggestions**, when it presents the guide; pp-suite names none.

### Measuring, and the tools the agent may use

The quality targets of the design (a latency, a number of steps) are declared. Declared is not measured. The experience entry of
`.sddpp/standards.yaml` can carry two more fields, both decided by a person, because an agent will run what they say:

| Field | What it is |
|---|---|
| `measure_command` | One line: the command that measures the quality targets and prints the numbers. The project declares it as it declares `app.check`; **pp-suite ships no tool and runs nothing itself**. In `delegate` mode an agent may propose one (`ppc ask experience --measure "<command>"`); the person reads it and decides |
| `measure_declined` | Why a person decided that no command measures the quality targets (`ppc ask experience --no-measure`, then `ppc decide-standard experience --measure-none --reason "<why>"`). `S04` stops saying so; a command decided later replaces it. The targets stay declared and are looked at by a person |
| `allowed_tools` | The tools the agent may run to look at or measure what was built, authorized once. Run **temporarily and outside the repository** (`npx`, `uvx`, a scratch directory), never added to its dependencies. A tool outside the list is asked about: **use it once** (nothing recorded), **add it to the list** (`ppc decide-standard experience --add-tool "<name>"`) or **no** |

Both are set with `ppc decide-standard experience --measure … | --tools "a,b" | --add-tool …`, which changes the adopted answer
(the choice stays and the earlier one goes to history), and a new choice keeps them unless it says otherwise. `decided_on` does not
move on such a change: it is the day the terms of the standard were decided, and it says which closed slices wait for a glance or a
review, so adding a tool must not make them stop waiting. The command has its own day (`measure_on`), `decided_by` is whoever made
the last change, and every earlier state stays in `history`. The guard refuses the fields written by hand.

The audit of a slice runs the command and records `measurements` (`qa`, `command`, `value` as printed, and `met`, the auditor's
reading of the target; `ppc finish` checks the shape and that the quality attribute exists, and **does not judge `met`**). Two
warnings: `S04` when a slice closed against a performance or usability target and no command is declared, and `W10` when one is
declared and a slice closed after it did not record the measurement.

What it cannot do: tell whether the command measures what the target says, or whether a tool is safe. The names in the list are
the person's decision on the agent's suggestion; pp-suite verified none. Whether to put an unknown tool's code on the machine is
the person's judgment, which is why the agent says what it is and where it comes from first.

**Status (2026-11-21).** Built and tested: everything in this section and the ones above, with the prompt `/pp-experience` (and the
step added to `/pp-audit`) **written and not yet run by an agent on a real project**. It tells the agent to name tools only as its own
suggestions, which pp-suite did not verify; nothing checks that it does. **Nothing planned is left from the plan of 2026-11-20.**
Not measured: whether any of it makes what is built better.

## Code review: the sixth standard

Added 2026-12-11, decided by the owner over one role per command. Claude Code ships review commands of its own: `/code-review`,
which reports correctness bugs at a level from `low` to `max`, and `/simplify`, which applies cleanups and looks for no bugs. Both
are commands the model may invoke, and both cost tokens on every slice they run in. Making each one a tool role would ask the person
"which tool for code review?" when there is one answer, and every new command would bring a role, a question, a rule and their
tests. So the choice is one standard, and the commands are rows of a table of steps (see [how it works](how-it-works.md#steps)):

| Choice | What runs when a slice closes |
|---|---|
| `none` | Nothing beyond the tests and `ppc check-git` |
| `light` | `/code-review low` before a skeleton, feature or fix slice closes; each finding it reports becomes proposed debt |
| `full` | `light`, plus `/simplify` before the audit, which changes code inside the slice's components |
| `custom` | The person's own words, for a review done another way |

It is about how the project is built, like `git` and `ci`, so `none` is a choice and "not needed" is not. Recommended: `light` when
the design has a frontend, a backend or a library (code a person runs or calls), `none` otherwise; `full` is never recommended,
since it changes code and costs more. The id is `code-review`, not `review`, because `ppc ask review` already asks for a review
of the whole project (the experience standard, level 2). The `max` and `ultra` levels of `/code-review` never run from the flow:
they are the person's to ask for.

**Status (2026-12-11).** The standard, its schema, its recommendation and its question are built and tested. Not measured: whether
a review at the close finds what the tests miss, and at what cost per slice.

## Production: the optional standard

Added 2026-12-30, after a deploy done by hand on a small project ([operations](operations.md)). It records how a version reaches the
people who use it. pp-suite has no hosting of its own and calls no service: it keeps the project's commands, and a person starts them.

| Choice | Who deploys |
|---|---|
| `platform` | The hosting platform, when the main branch changes. There is no deploy command to record |
| `on-approval` | The project's own command, when a person picks it in the panel. `deploy_command` is required |
| `custom` | The person's own words |

**It is optional.** A project that says nothing about it gets no `S01`, no question before planning and no turn in `ppc next`, and
"take the recommendations" does not decide it. It is asked only with `ppc ask production` or `/pp-standards production`, or set up by you in `/pp-settings`, in **Deploy**.

| Field | The one-line command that |
|---|---|
| `deploy_command` | puts a version in service (never with `platform`) |
| `verify_command` | says whether the version in service answers |
| `rollback_command` | goes back to the previous version. It does not undo a change to a database |
| `ready_command` | says whether the commit may be deployed, such as its CI being green |
| `errors_command` | lists the errors in service as JSON, only reading ([incidents](incidents.md)). Several, separated by ` ;; ` |
| `alerts_command` | lists the alerts of what is in service as JSON, only reading ([incidents](incidents.md#from-a-monitoring-tool)). Several, separated by ` ;; ` |

- **The agent proposes the commands and a person records them.** `ppc ask production --deploy "<command>" ...` shows each one as it
  will run, and says so when there is no way back or no check. The guard refuses the fields from an agent.
- **No secrets.** The file is in git, so a command that seems to carry a token, a password or a key is refused. It
  recognizes the usual shapes, not every one. A variable (`$DEPLOY_TOKEN`) is refused too: the shell would replace it with its value on
  the way from the panel to the file. Put the command in a script of the project that reads the environment.
- **Recommended:** `platform` when the repository has `vercel.json`, `netlify.toml` or `render.yaml`; otherwise `on-approval`. A file
  does not prove that the platform is connected, so the person confirms it.

### Deploying and going back

`ppc ask deploy` puts the question: which commit, what it adds to what is in service, the command that will run and whether there is a way
back. The option carries the commit, `ppc deploy <commit>`, so if the main branch moves in between nothing is deployed.

| `ppc deploy` | `ppc rollback` |
|---|---|
| Only the main branch, with nothing uncommitted | From any branch and with changes at hand: it is for an emergency |
| Runs `ready_command` first, and stops if it fails | — |
| Runs `deploy_command`, then `verify_command` | Runs `rollback_command`, then `verify_command` |
| If either fails, says to go back before looking for the cause | If either fails, says to see to the service by hand |

- **Each try is an annotated tag**, `pp-release/001`, on the version it was about, with how it ended, who picked it and when. A file would
  need a commit, and where a platform deploys on every commit that commit would start another deploy. `ppc` does not push the tags: until
  someone does (`git push origin pp-release/001`), another clone does not know them, and two clones can give the same number.
- **The output of the commands is shown and never kept**: it may hold secrets.
- **A try that was cut** (the laptop slept, the session was closed) counts as not certain until the next one ends well.
- **`ppc releases`** says what is in service by these records. A deploy made any other way is not in them.
- **`verify_command` runs once.** If a version takes time to start, the project's command is the one that waits.
- The guard refuses `ppc deploy` and `ppc rollback` without the person's answer, and the project's own two commands when the agent runs
  them directly. It reads the text of the command: a script that runs them inside is not seen, so a protected environment of the
  hosting platform is still worth having.

### Mark the version where you watch

Sentry and Grafana can show which version was in service when something began to fail, if somebody tells them. That is part of the project's own deploy, so it
goes in its commands and needs no field here: a script of the project, after what deploys and after what goes back
(`npm run deploy && sh ops/mark-release.sh`). `ppc deploy` and `ppc rollback` give the commands two variables:
`PP_RELEASE_VERSION`, the commit (empty when going back to a version that is not on record), and `PP_RELEASE_KIND`, `deploy` or `rollback`.

```sh
#!/bin/sh
# mark-release: tells the monitoring tools which version is in service. It always ends well: the version is in service, marked or not.
version=${PP_RELEASE_VERSION-$(git rev-parse HEAD)}
kind=${PP_RELEASE_KIND:-deploy}
[ -n "$version" ] || { echo 'The version is not known, so it was not marked.' >&2; exit 0; }

# the same name as `release` in Sentry.init()
release="acme/shop@$version"
{ sentry release create "$release" --project shop --finalize && sentry release deploy "$release" production; } >/dev/null \
  || echo 'Sentry was not told which version is in service.' >&2

printf '{"text":"shop %s in service (%s)","tags":["deploy","shop"]}\n' "$version" "$kind" | gcx annotations create -f - >/dev/null \
  || echo 'Grafana was not told which version is in service.' >&2
exit 0
```

Keep the half you use. What was seen with `sentry` 4.9.0 and `gcx` 1.12.0:

- **It needs an account that can write**, and reading does not: use another one, only where the deploy runs (`SENTRY_AUTH_TOKEN` for Sentry, a service account
  with the Editor role for Grafana). With the Viewer account Grafana answers 403.
- Sentry has to have the release before its deploy; creating it twice does no harm.
- **`Fixes <ID>` closes the error when the commits are given to a release** (`sentry release set-commits`), even if that version is not in service yet. So give them
  after the deploy, not in the build. It needs no GitHub integration with `--local`, and then it **sends the messages and the authors of the commits**, with
  their emails, to Sentry: that is for a person to decide, and the script does not do it.

### A check that sees what matters

A `verify_command` that only asks whether the service answers passes while a page fails: it happened in the [pilot](operations.md). `/pp-release` says so when it
finds one, and offers to plan a slice for a command that walks the acceptance criteria that matter most in the version in service and compares **what
they give**, not only that they answer. It has to leave nothing behind, reach nobody (no charge, no email) and end with an error when something is wrong.

The same command can run on a schedule (a workflow of GitHub Actions, Checkly, Grafana Synthetic Monitoring), so that it also sees what breaks with no deploy. pp-suite
does not run it and has not tried those: where to run it, and with which account, is yours to choose.

### `/pp-release`: the moment, and what to look at after

`ppc` runs and records; `/pp-release` is the agent's part around the click. Before: the main branch is up to date and its CI is green, what
`ppc release-check` says, and any migration that going back would not undo. After: the errors since the deploy, at once and again after
five minutes, because a service that answers can still fail in a page, and errors take a while to show. If something urgent appears, it offers to go back first and looks for the cause later.

With a `deploy_command` on record, and only then:

- **`ppc next`** names the closed slices that are not in service (`deploy` in `--json`), beside the next step and never instead of it: only on
  the main branch and with no slice in progress. `/pp` says it once and offers `/pp-release`. When what is in service is not certain, it says so
  always, and first; the start of a session says only that.
- **`ppc release-check`** has a Production row. An uncertain service holds the project up; slices that wait do not. Where nobody
  decided this standard, it is one line under "Worth a look", in every project.
- **What to look at and what is urgent** is the `operations` [practice](practices.md): write yours to change it.

With `platform` there is no command, so `ppc` says nothing: it does not know when the platform deployed. `/pp-release` waits for it, runs
the check and looks at the errors.

**Status (2026-12-30).** Built and tested, with scripts that only write a line. `/pp-release` was seen in
[two sessions on a throwaway project](operations.md#pp-release-in-real-sessions).
`ppc` cannot tell whether a `rollback_command` really goes back: try it before you need it. Used for one deploy of the
[pilot](operations.md#pp-release-in-real-sessions), a container on one laptop. **Not seen:** a hosting platform, and `ppc rollback` in a real project.
