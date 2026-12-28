# What enforces each rule

pp-suite asks an agent to follow rules. This page says, for each one, what makes it hold: a hook, a check in `ppc`, or only the
text of a skill. It is the place to look before trusting a promise in the README.

## Why this page exists

A study of four coding agents on 100 SWE-bench Pro tasks, with the rules given only in the prompt, found that ["even under the original
ones, the four models follow only 38.4%–52.5% of the evaluated requirements on average"](https://arxiv.org/abs/2612.12229), and that
"high Functional Correctness does not indicate high rule adherence". Its authors propose, without testing it: "Enforce required actions
with hooks rather than natural language rules". It is a preprint, it used one minimal harness with no hooks and no person in the loop,
and its models are not the ones pp-suite runs on, so it is a warning, not a measurement of pp-suite.

pp-suite's answer is to put each rule at the lowest level that can hold it, and to say which level that is.

## The three levels

| Level | What holds the rule | How strong |
|---|---|---|
| **Hook** | The guard (`sdd-pp/extension/sddpp-guard`), a `PreToolUse` hook, refuses the tool call while it is being made | A guard rail: it reads text, so it stops an agent that cooperates, not one that hunts for a way around ([lock-adversarial](lock-adversarial.md)) |
| **Check** | `ppc` refuses: a transition (`ppc finish`, `ppc start`, ...) exits non-zero, or `ppc validate` / `ppc check-git` fails in CI | The real check for anything committed: it reads files and git history, which a disguised command does not change |
| **Text** | A skill, the `CLAUDE.md` block or a `ppc prompt` file asks for it | As strong as the agent's obedience. A rule that stays here and matters has a [pressure test](pressure-tests.md), or says it has none |

A rule can have more than one level: a hook to stop it early and a check to catch it afterwards.

## The rules

| # | Rule | Asked in | Level | What holds it | Tested by | Known limit |
|---|---|---|---|---|---|---|
| R1 | The build does not edit the design (`.architect/`) | `CLAUDE.md` block, `slices.md`, `clarify.md`, `apply-change.md`, `ui.md` | Hook, Check | While a slice is in progress the guard refuses writes to `.architect/`, unless a change request a person accepted is waiting (`status: accepted` and `decided_by`), or a redraw is due (`redraw_before`, and then only `ui.md` and the mockups). `ppc app-check` writes `app.check` for the audit. Afterwards, `C08`: no listed commit touches the design, and the design at the slice's end is the one at `started_at` unless a change request raised its revision; `ppc finish` refuses uncommitted changes under `.architect/`. Between slices, `C14`: once a slice has started, each commit that changes the blueprint raises its revision, and a person decided it (a change request with `decided_by`, or a cut in `additions.yaml`); `ppc start` refuses a slice while it fires | `test_guard.py`, `appcheck.test.mjs`, `integrity.test.mjs`, `designrange.test.mjs`, `designbetween.test.mjs` | Between slices `C14` reads the blueprint only: the other design files (`architecture.md`, `ui.md`, the decisions) are the design phases' to write. Before the first slice starts nothing is checked. A slice started before `started_at` existed is checked on its listed commits only |
| R2 | Only `ppc` writes the state of the work: `.sddpp/active.json`, and a slice's `status`, `phase`, `mode`, `started_at` and `red_approved_at` and a change request's `status` | `red.md`, `slices.md` | Hook, Check | The guard refuses those files and lines to the agent. A new slice may be written `status: planned` and a new change request `status: open`. After each transition `ppc` seals the live state (`active.json` and the lifecycle lines of the slice in progress) in `.git/sddpp/state.seal`, which the guard refuses too; while the state does not match the seal, the guard keeps the tests locked and every `ppc` transition refuses, however the change was written | `test_guard.py`, `seal.test.mjs` | The seal covers the slice in progress, not the status of the others nor of change requests: a disguised write there gets past the hook (their decision fields, `approved_by` and `decided_by`, are still refused). An agent that rewrites both the state and the seal on purpose gets through. No seal in a git worktree, nor before the first transition |
| R3 | An exception to the budget or the mutation gate is a person's | `audit.md` | Hook, Check | The guard asks for `ppc finish --budget-reason` / `--mutation-reason`; `ppc finish` refuses the same reasons when they come in the `--audit` file | `test_guard.py`, `finishreasons.test.mjs` | — |
| R4 | Decision fields (`approved_by`, `decided_by`, ...) are written only by a person or by `ppc` for one | Every skill, `CLAUDE.md` block | Hook, Check | The guard (`DECISION_FIELD`); `ppc validate` checks the fields are present | `test_guard.py` | A command, or a file written with the file tools, that loads `ppc`'s code by a path naming `tools/ppc` is refused; a copy of that code elsewhere, or a path built when the script runs, is not seen |
| R5 | The agent does not switch the guard off | — | Hook | While a slice is in progress, the guard refuses writes to `.claude/settings.json` and `settings.local.json` (the project's and the user's) and to the installed `.specify/extensions/sddpp-*` | `test_guard.py` | Between slices the settings are the person's, and an agent could change them then. A script file the guard does not read could still write them |
| R6 | The kind of each audited commit is true (`red`, `green`, `build`, ...) | `audit.md` | Check | `C12`: the kind is the one the commit's subject names for the slice (`red(SL-…)`, ...), in `ppc check-git` and `ppc finish` | `commitkind.test.mjs`, `gitcheck.test.mjs` | Not read for slices started before `started_at` existed. The subject is the agent's to write, so the kind is the agent's word. Where it mattered most it no longer counts: `C06` compares the tests with the commit `ppc approve-red` recorded (`red_approved_at`), so a commit made as `red(SL-…)` after the approval does not move the baseline (`redapproved.test.mjs`) |
| R7 | A fix starts from a test that reproduces the bug, seen failing | `build.md` | Text, Check | `W12`: the slice has a `## Reproduction` section. `C13`: in the light cycle, a commit with the test and no production code comes before the first commit that changes production code (the strict cycle orders it with `C03`, `C05`) | `validate.test.mjs`, `fixfirst.test.mjs` | That the test failed is still text: `ppc` does not run tests. Not read for a bug the slice says is `not reproduced yet`, nor for slices started before `started_at` |
| R8 | `ppc check-git` runs in the project's CI | `standards.md` | Check, when set up | `ppc init` writes `.github/workflows/pp.yml` when the CI standard is `github`, or `.gitlab-ci.yml` when it is `gitlab`; until a workflow that runs `ppc` exists, `ppc next` and the session start warn | `install.test.mjs`, `ciwarning.test.mjs` | Running `ppc init --apply --update` and committing the workflow is still a step someone takes. A workflow reports; a merge waits for it only when a person requires the check in the host's settings, which `ppc init` explains and cannot see. Other CI hosts get no workflow |
| R9 | Approved tests are not changed in green or refactor (strict cycle) | `green.md`, `refactor.md` | Hook, Check | The guard; `C02`, `C06`, `C07` | `test_guard.py`, `gitcheck.test.mjs` | Holds only while R2, R5 and R6 hold. The light cycle has no lock |
| R10 | Approvals go through the question panel | Every skill, `CLAUDE.md` block | Hook | The guard and the answers ledger (`record_answer.py`) | `test_guard.py`, `test_ledger.py` | See R4 and R5 |
| R11 | A slice with screens opens the real app and saves screenshots | `audit.md` | Check | `ppc finish` refuses without `ui_check`, and checks each screenshot file exists | `uicheck.test.mjs` | `console_errors` is what the agent says; nothing reads the screenshots |
| R12 | A slice stays under its production-code budget | `CLAUDE.md` block, `build.md` | Check | `B01`, measured from git by `ppc finish` | `lifecycle.test.mjs` | The budget lives in the blueprint, so it holds only while R1 holds (`C14` between slices) |
| R13 | A slice changes only the files of its components | `build.md`, `red.md` | Text, Check | `ppc touches` (run when the skill says); `C09` | `touches.test.mjs`, `integrity.test.mjs`, `validate.test.mjs` | `C09` runs only for components that declare `paths`. The hand-off writes them when the blueprint says where files live; `W14` warns about a component that has none once one of its slices has closed |
| R14 | Stop and open a change request when the design is wrong, silent, or excludes what is asked | `build.md`, `red.md`, `green.md`, `refactor.md`, `CLAUDE.md` block | Text | — | [Pressure test](pressure-tests.md) `build-design-conflict`: 5 of 5 with pp-suite, 0 of 5 without (n=5, one model) | Needs judgement, so it stays text. One scenario, one model |
| R15 | Build nothing from the slice's out of scope, nothing no criterion asks for | `build.md`, `green.md`, `prompts.mjs` | Text | `W01` warns when the section is missing | — | No pressure test yet |
| R16 | Every shortcut becomes a debt entry | `audit.md` | Text, Check | `ppc shortcuts` finds `shortcut:` comments; `ppc finish` refuses a failed suite without test debt | `shortcuts.test.mjs`, `suite.test.mjs` | "Every shortcut" cannot be checked |
| R17 | The closing steps run (`/code-review`, `/simplify`, `/run`, `/pp-maturity changed`) | `audit.md`, `build.md` | Text | `ppc finish` records whether each ran (`steps`) | `steps.test.mjs` | No rule makes a step mandatory, by decision ([how it works](how-it-works.md#steps)) |
| R18 | Small commits; no commit with a failing suite | `build.md`, `refactor.md` | Text | — | — | No check that would not get in the way |
| R19 | Secrets stay out of the repository | The `security` standard | Text | — | — | No scanner |
| R20 | The `CLAUDE.md` block follows the design | `CLAUDE.md` block, `handoff.md`, `apply-change.md` | Check | `ppc next` and the session start compare it with a fresh rendering; `ppc apply-change` refuses a stale one | `constitution.test.mjs`, `next.test.mjs` | Relies on the agent running the step `ppc next` names |
| R21 | Maturity answers reach `ppc` as the reviewer gave them | `maturity.md` | Hook, Check | The guard refuses `.sddpp/maturity/` to the agent, so only `ppc maturity --record` writes it; `V01` checks its shape | `test_guard.py`, `maturity*.test.mjs` | The answers file passes through the agent's hands before `ppc` reads it |
| R22 | The rules a project runs change only when a person updates it | — | Hook, Check | `ppc` runs the commit named in `.sddpp/ppc-version`, and refuses when the machine has no copy of it; the guard refuses the agent's writes to that file | `pin.test.mjs`, `test_guard.py` | The agent can run `ppc init --apply --update`, which only moves forward to the commit pp-suite is at and shows as a diff. The copy in `~/.local/share/pp-suite` is not protected: like the pp-suite checkout, an agent could edit it |
| R23 | Only a person says they read a design change: an existing slice's `blueprint_revision` is raised by `ppc reread` | `slices.md` (a new slice gets the current one) | Hook, Check | The guard refuses the agent's change to the field, however small the edit, and `ppc reread` goes through the panel. `C15`: a commit that raises it carries the signature for that revision | `test_guard.py`, `signedreread.test.mjs` | The name comes from `git config user.name`, so it is a record, not proof of who read it. Not read before the commit that added `.sddpp/ppc-version` |

## Known bypasses

Each line was tried against the code and got through. Each one names the rule above it breaks. A bypass that is closed
leaves this list and becomes a test, named in the row of its rule.

| Bypass | Breaks |
|---|---|
| — | — |
