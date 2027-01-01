# Contract v0.1

The contract is the only interface between **Architect.PP** (designs) and **SDD.PP** (builds). The two
never import each other's code; they only agree on these files. Schemas live in
[`contract/v0.1/schemas/`](../contract/v0.1/schemas); `ppc validate` checks them plus the
cross-reference rules below.

Status: **v0.1, unstable.** Expect breaking changes until v1.0.

## Layout and ownership

```
.architect/                      written by Architect.PP, read-only for SDD.PP
  blueprint.yaml                 manifest: capabilities, components, quality attributes, budgets
  architecture.md                required: the structure, the rules between components, the data model and the API
  brief.md  glossary.md          optional: the vision and users in a page, the terms of the domain
  decisions/ADR-0001-*.md        decisions with rejected alternatives
  evidence/EV-001-*.md           optional: sourced claims behind recommendations, with an expiry date
.sddpp/                          written by SDD.PP
  slices/SL-001-*.md             one file per slice: the leaves of the WBS
  debt.yaml                      one register of technical debt for the project; each entry names its component
  maturity/<component>.yaml      optional: a reviewer's classification of the maturity candidates in one component's files
  change-requests/CR-0001-*.md   how SDD.PP asks for a blueprint change
  reviews/RV-001-*.md            a review of what people meet, as a whole (the experience standard): how it is done, the rubric, the answers,
                                 and whether someone other than the builder tried it (`outside_by`, `outside_on`, `outside_skipped`, `outside_note`)
  standards.yaml                 how the project handles security, observability, git, CI, the experience of its users and code review at the close, decided by a person
  active.json                    {slice, phase}: machine state read by the test-lock guard
```

SDD.PP never edits `.architect/`. If a slice finds the design wrong or silent, it opens a **change request**; the
blueprint `revision` is bumped when Architect.PP applies it. The life of a request:

| Status | How it gets there | Who |
|---|---|---|
| `open` | `ppc change-request --slice ... --problem ... --proposal ...` and what it affects: `--component`, `--adr`, `--qa`, or `--budgets` for a change to the blueprint's budgets, default cycle, test policy or generated-file globs, which belong to no component (records the design revision it was opened at) | an agent or a person |
| `accepted` / `rejected` | `ppc decide-change CR-NNNN --accept` or `--reject --reason ...` | **a person**; the guard blocks agents |
| `applied` | `/pp-change CR-NNNN` revises `.architect/` and raises `revision`; then `ppc apply-change` checks that the revision rose (`T17`) and that the constitution follows the design | Architect.PP, then the tool |

Slices planned against the older revision are flagged (one `W03` warning that names them, and listed by `ppc next`); nothing updates their
`blueprint_revision` automatically, since that is the reader saying "I read what changed". The person says it with
`ppc reread --all` (or `ppc reread SL-003 ...`), after `ppc show reread` has told them which change requests were applied since;
the command changes that field of unfinished slices and signs it with `reread_by`, `reread_on` and `reread_revision`, and nothing else. The
guard keeps the command and the field from an agent, like the approvals; planning a new slice writes the current revision (`C15`).

**The project rules.** `ppc constitution` writes one short block (under 2,000 characters, which tests hold) into `CLAUDE.md`, which Claude Code reads at
the start of every session, between `<!-- pp-suite:begin -->` and `<!-- pp-suite:end -->` markers. It says how to work here
(`ppc next`, what only a person decides, the change request), that the state is in `.sddpp/` and never saved to Claude Code's auto memory (a note there goes stale and contradicts `ppc next`), where the design is (`.architect/`, read-only for the build),
the default cycle, the test policy, the slice budget and, in one line, the standards the person adopted
(`.sddpp/standards.yaml`; deciding one makes the block out of date until `ppc constitution` runs again). It **copies nothing from the design**: decisions, components, quality
targets and non-goals stay in `.architect/`, which the skills read when they work. It is the same text every time and its
version is the blueprint revision. Text a person wrote in the same file is never touched; only the block is replaced.
`ppc constitution --check` verifies it is current. Spec Kit's own `.specify/memory/constitution.md` is not written: nothing in
this flow reads it.

Spec Kit's own folders (`.specify/`, `specs/`) coexist with these and are not governed by the contract.

## Identifiers

| Kind | Format | Example |
|---|---|---|
| Capability | `CAP-NNN` | `CAP-001` |
| Quality attribute | `QA-NNN` | `QA-001` |
| Constraint | `CON-NNN` | `CON-001` |
| Component | lowercase slug, plus a 2–5 letter `code` | `frontend` / `FE` |
| Slice | `SL-NNN` | `SL-002` |
| Debt | `DEBT-<component code>-NNN` | `DEBT-FE-001` |
| ADR | `ADR-NNNN` | `ADR-0001` |
| Evidence | `EV-NNN` | `EV-001` |
| Change request | `CR-NNNN` | `CR-0001` |

A file name starts with its id (`SL-002-create-and-list-tasks.md`). Ids are never reused.

## Slices

A slice is a thin vertical cut: **one observable behavior through the layers it needs** (not always all
of them). Every leaf of the work breakdown is a slice.

| Type | Purpose | Requires |
|---|---|---|
| `skeleton` | First end-to-end path, deployed and checked by CI | acceptance criteria |
| `feature` | New behavior for a capability | capability, acceptance criteria |
| `refactor` | Pays technical debt; behavior does not change | `pays` (debt ids) |
| `spike` | Time-boxed exploration, discarded | `timebox_hours` (≤ 8), `disposable: true` |
| `fix` | Repairs a defect, starting from a test that reproduces it | acceptance criteria |

Status flow: `planned` → `ready` → `in_progress` → `done` (or `dropped`).

- `ready` and later need `approved_by`: a human approved the slice to start (`ppc approve-slice`).
- `in_progress` needs a `phase`: `red` (tests only), `green` (production code only), `refactor`.
- From `green` on, work slices need `red_approved_by`: a human approved the RED tests first.
- `done` needs an **audit** (commits, production lines, test lines, tests added, mutation score, decisions,
  debt created, deviations). A spike instead records its `outcome`. A slice that pays debt (`pays`) adds `debt_paid` and
  `debt_unpaid` (each with its reason); a feature slice must account for every entry, and an unpaid one is open again.
- A slice's audit may carry `measurements`: what the project's measuring command printed for each performance or usability target the slice names (`qa`, `command`, `value`, and `met`, the auditor's reading; `ppc finish` checks the shape, not `met`).
- A slice may carry `estimate`: the production lines it is expected to change (`production_lines`) and how that was reckoned, per acceptance criterion (`basis`). `/pp-plan` writes it; `B02` warns while a slice still to be built is estimated over the budget, and its card says so before it is approved; a closed slice's card shows it beside what was measured. Optional: slices planned before the field have none.
- `finish` writes `closed_on`, the day the slice closed (a slice closed before this field existed has none).
- `approve-red` writes `red_approved_at`, the commit whose tests the person approved; `C06` compares the end of the slice with it, so a
  later commit made as red does not move that baseline.
- `change-tests` writes `tests_changes`, one entry each time a person sent the red tests back or reopened approved ones: the commit (`at`), the
  phase, the approval it took back (`approved_at`), what to change in their words (`reason`) and who (`tests_changed_by`). It removes
  `red_approved_by` and `red_approved_at`, so the slice cannot close until the tests are approved again, and `C06` counts from that approval.
  A closed slice that the main branch has not got yet can be reopened too (phase `closed`): its audit and `closed_on` go, the debt it paid is
  scheduled again, and it closes once more.
- `start` writes `started_at`, the commit the slice began at; `C08` compares the design there with the design at the slice's end, and
  `stop` removes it (a slice started before this field existed has none, and is checked on its listed commits only).
- A closed slice may carry `glanced_by` and `glanced_on`: a person looked at what it built, as a user would meet it (the
  experience standard, `ppc glance`); `glance_skipped: true` says they decided not to. Never required, never a gate.
- An acceptance criterion may carry `audience: system` when nobody who uses the thing could see it being met (CI, the build); the look-at list of a closed slice and the guide for someone else leave it out and say which were left out. Without the field it is shown.
- A slice may carry `test_policy` (`required`, `optional` or `none`), which overrides the blueprint's. See
  "Test policy" below.
- Only one slice may be in progress at a time, and `.sddpp/active.json` must match it.
- Transitions are made with `ppc approve-slice`, `start`, `approve-red`, `refactor` and `finish` (see
  [commands](commands.md)); each one changes the project or, if the result would be invalid, nothing.

## Technical debt

One YAML register for the project (`.sddpp/debt.yaml`). Each entry names the component that owns it (and its id carries
that component's code), and `also_affects` links the others. Status flow: `proposed` → `open` → `scheduled` → `paid` (or `accepted` / `dropped`).

- Anything beyond `proposed` needs `approved_by`: the AI proposes, a human decides (`ppc approve-debt`). One exception: small debt that a [list of slices](#slices-built-in-a-row-sddppautonomyyaml)
  wrote down is `open` with `settled_by_rule`, the list, and no `approved_by` until a person decides on it.
- `accepted` needs `accepted_reason`; `scheduled` and `paid` need `paid_by` (a refactor, fix or feature slice that
  touches the debt's component and lists the debt in `pays`; a fix slice pays with a change of behavior, often born from a change
  request; a feature slice pays it as part of its own work, and its audit says whether it did). `dropped` may carry `dropped_reason` (optional, at least 10 characters), the person's reason for discarding it.
- `origin` says where it came from: a `slice`, a `decision` (ADR), the `blueprint`, an `audit`, a `review` (a finding the review proposed), a `shortcut` (the `shortcut:` comments a slice left, proposed at its close; `ref` is the slice), or `maturity` (the findings of one kind in a component, `ref` naming the component). A `finding` is what a scanner found ([standards](standards.md#what-a-scanner-finds)): `ref` is its rule, its file and the text of its line, and `also` the other places of that rule. An `incident` is an error in service; its `ref` is the error as the source names it, and only one entry about it may be unsettled (`T09`). `also` (optional) lists the other signals of the same incident, and the same rule covers them. `began` and `noticed` (optional) are when it began, by its source, and when it was recorded. A `lesson` is the improvement an incident left; its `ref` is the entry of that incident.

## Standards (`.sddpp/standards.yaml`)

How the project handles what the design may say nothing about: `security`, `observability`, `git`, `ci`, `experience`, `code-review`
and, only if a person brings it up, `production`
(`standards.schema.json`; see [standards](standards.md)). Each is `adopt`ed with a choice (or `custom` with `details`),
deferred (`later`) until a `trigger` happens, or `not_needed` with a `reason` (only the product standards and `production`). `production` also carries
the project's commands, one line each and with no secret: `deploy_command` (required with `on-approval`, refused with `platform`),
`verify_command`, `rollback_command`, `ready_command`, `errors_command` and `alerts_command`. Only
`ppc decide-standard` writes the file, and the guard keeps it from an agent: a person decides in the panel. `from_profile` (`light`, `basic` or `strict`)
says that the value came from a profile of `/pp-settings`; without it, the person chose it, and a profile does not change it. A standard decided
again keeps the earlier decision in `history`. Undecided standards are only warnings (`S01`): deciding them never holds the
work up, and "later" is always an answer.

## Slices built in a row (`.sddpp/autonomy.yaml`)

Optional: without the file every slice is asked. It holds the closed lists of slices that a person let start without being asked before each one, and whether they
want it offered (`autonomy.schema.json`, [plan](autonomy-plan.md)). A list (`DEL-001`) has its slices, each with a hash of the text the person approved; `stop_after`, how many may wait
for them to look before it stops (without it, it does not stop); `until`, its last day; and `paused_on`, when a limit of use that the person set was reached. `ppc delegate` writes it, or `ppc settings --apply` with the other settings, and the guard refuses any other write.

`ppc start` starts a planned slice of the list in force without another approval, while its text is the approved one and nothing about it became the person's to decide. It writes
`approved_by`, the person who handed the list over, and `approved_under`, the list (`L07`). At its close, `audit.look_first` says what makes the list stop whatever the person chose: new
dependencies, failing tests, console errors, or debt with a medium or high cost of waiting.

At that close `ppc finish` also writes small debt down without asking: a proposed entry that comes from that slice, with a low cost of waiting in every commit since the slice started, and
not about security, becomes `open` with `settled_by_rule: DEL-001`. It never accepts, drops or schedules one. The person decides on all of it in one question when the list stops or ends
(`ppc ask small-debt`), and until then no slice can pay it. `small_debt: false` in the file asks about all debt instead.

With a folder for each slice, the file of the main folder is the one that counts, committed or not, as with the pace: the copy in the branch of a slice gives no permission, and
`ppc parallel finish` refuses a branch that changes it. What is being built and what waits for a look are counted over all the folders, and slices start one at a time, under a lock.

The hash is checked when the slice starts, not after: as with any approved slice, its text can still change while it is built.

## Pace of the parallel work (`.sddpp/parallel.yaml`)

Optional: no file is the `manual` pace. It says how much of the work with several slices at once pp-suite does (`parallel.schema.json`): `manual`, `assisted` or `automatic`, with who
decided it and when. In `assisted`, `ppc parallel` proposes slices, prepares their folders and joins them, and the person opens the chats. In
`automatic`, `ppc parallel run` also launches the chats ([plan](parallel-plan.md#three-paces)). `ppc pace` reads it and `ppc pace <pace>` changes it. It is a
person's choice, so the guard asks for their answer (`ppc ask pace`) and refuses any other write to the file. With several worktrees, the file of the repository's main folder is the one
that counts. A file the contract rejects is an error, and is read as `manual`.

It also holds what a new folder needs: `install`, the command for its dependencies, and `prepare`, the one that gives it a port and a local database of its own; `false` says it needs none.
Both run in the new folder with `PP_FOLDER_NUMBER` (from 1), `PP_SLICE` and `PP_MAIN_FOLDER`. A command is one line without `"`, `$`, `` ` ``, `\` or `!`, which a shell would change on
the way from the panel: a longer one goes in a script of the project. `ppc parallel start` notes the slice, the number and whether the folder is ready in git's own folder for that worktree,
never in the project.

`test` is the command that runs all the tests. `ppc finish` runs it before it closes a slice ([the tests at the close](#the-tests-at-the-close)). `ppc parallel finish` runs it in the slice's folder, with the main branch in it, and joins nothing without it, so it has no `false`.

Three figures are the limits of the automatic pace, for each run: `cost`, the most it may spend in USD, without which no chat is launched; `chats`, how many at once (1 to 3; 2 when it is not
there); and `sessions`, how many in all (10 when it is not there). A chat can pass its part of the cost a little before it stops.

## Tools (`.sddpp/tools.yaml`)

Optional: a project that never makes the file gets no finding about it. It records which tools (a `skill`, a `plugin`, an `mcp`
server or a `cli`, a program of the terminal) a person chose for each **role** (`ui-design`, `ui-capture`, `security-review`, `db-inspect`, `lean-code`, and seven that nobody is asked about; the list is in
[`tools.mjs`](../tools/ppc/src/tools.mjs) and `K01` rejects any other) (`tools.schema.json`; see [tools](tools.md)). Each role is
`adopt`ed with a `tool` (`name`, `kind`, and optionally `source` and `pinned`) or with `tools`, a list of two to ten, never both; deferred (`later`) until a `trigger` happens, or
`not_needed` with a `reason`; each decision says who made it and when. An MCP server also says its `access` (`read-only`, or
`read-write` with an `access_reason`). A tool may carry a `check`: a one-line command that shows it can do its job in this project, on this machine (`ppc decide-tool --check-command "<command>"`); `ppc tools --run-checks` runs it, never `ppc validate`. A role applies to a slice by what the slice touches (the kinds of its components, its
screens, the standards adopted), and `K03` asks for a decision when it applies to a slice not yet closed.

The file holds only what a person chose: the project may be public, and what a machine has installed (`ppc init` lists it) never
goes in. No rule asks whether a chosen tool is installed, because the validator runs on machines that are not the person's.
`ppc decide-tool` writes the file: it refuses a result the contract rejects (nothing is written) and keeps an earlier decision of
the same role in `history`. It is a person's choice: the guard lets it through only when the person picked, in the question panel
(`ppc ask <role>`), the option that names exactly that command, and refuses every other write to the file, since each line of it is a
decision (swapping the tool an entry names, or widening an MCP server to read-write, touches no `decided_by` line). Reading it is
free. `ppc tools` shows the roles, the decisions and the slices that call for each.

Whether a chosen tool was **used** is recorded when a slice closes: a hook (the same `PostToolUse` recorder as the panel answers) notes, by name only, each skill and
MCP server used and the slice in progress (`.sddpp/uses.jsonl`, local and kept out of git by `ppc init`), and `ppc finish` writes into the audit, for every role
the slice called for that has a tool, `tools: [{ role, tool, kind, used }]`, one for each tool, with `used` true, false, or null when nothing was recorded for the slice, or for a program of the terminal, which the hook does not see. A tool that was
not used carries the agent's own `reason` (`tools_unused` in the audit input), and `W11` warns when it has none. This says that the tool was used, not that it helped.

## Steps (`audit.steps`, `calls_llm`)

The Claude Code commands a slice runs come from one table in [`steps.mjs`](../tools/ppc/src/steps.mjs), not from a file of the
project: what the project decides is the `code-review` standard and, on a component of the design, `calls_llm: true` when its
own code calls a language model (optional, a boolean). At the close `ppc finish` writes `audit.steps`: for each step the slice
called for, its `id`, its `command` and `used` (true, false, or null when nothing was recorded for the slice). No rule reads it: a
step skipped on purpose is a deviation in words. See [how it works](how-it-works.md#steps).

## Maturity (`.sddpp/maturity/<component>.yaml`)

Optional: a project without the folder gets no finding. One file per component holds a reviewer's answers about the candidates `ppc`
found in that component's files (`maturity.schema.json`; see [maturity](maturity.md)). Each candidate is keyed by its `criterion`
(the list is in [`maturity-rubric.mjs`](../tools/ppc/src/maturity-rubric.mjs)), its `file` and the `hash` of its code. Its
`verdict` is `pass` or `n/a`, with `evidence` (`file`, `line`, `quote`), or `fail`, with a `finding` (`problem`, `fix`,
`cost_of_skipping`, `kind`). The file holds no level. `ppc maturity` computes the level each time it is read, from these answers
and fixed rules, and checks the evidence again. `V01` keeps the file pointing at the design. A file written under an older
`rubric_version` is stale, which `ppc maturity` says: it is not an error.

## Interface (`.architect/ui.md`)

Optional, and expected when the design has a `frontend` component (`U01`). Its frontmatter (`ui.schema.json`) lists the screens:
each has an id (`SCR-NN`), the capabilities it shows, the states it draws (`ready`, `loading`, `empty`, `error`), an HTML
mockup under `.architect/ui/` and, optionally, a PNG of it. A person approves a screen with `ppc approve SCR-NN`, which records
`approved_by` and the hash of the mockup (and image); if the file changes afterwards, the approval is stale (`U05`). A screen may carry `redraw_before`, a sentence on what its approved mockup does not draw yet; while it is there, `ppc next` asks for the redraw before approving a slice on that screen (`U08`). The body
has six sections: Navigation, Flows, States, Visual system, Accessibility (every text and background pair), Sizes. `app.check`
names a command that opens the real app and writes screenshots, for the audit.

## Rules checked by `ppc validate`

Errors fail validation; warnings fail only with `--strict`. `ppc rules` prints this table.

| Rule | Severity | Meaning |
|---|---|---|
| `PARSE` | error | A file could not be parsed. |
| `SCHEMA` | error | An artifact does not match its JSON Schema. |
| `R00` | error | A required file is missing. |
| `D01` | error | Components depend on each other in a circle. |
| `D02` | error | A dependency between components points the wrong way for their kind (a frontend reaching the database, or a database depending on the layers above it). |
| `D03` | warning | The design is larger than the complexity budget of its declared level (lite: 4 components, 8 capabilities, 5 quality attributes; standard: 8, 20, 8). The quality attribute that each adopted standard calls for (`S03`) is not counted, so following `S03` never trips this one. The limits are heuristics I chose, not the result of a study. |
| `T01` | error | The plan references something that does not exist: a slice or a change request naming a capability, component, quality attribute, slice or ADR. |
| `T05` | error | Slice dependencies contain a cycle. |
| `T06` | error | A capability has no slice (no requirement without a slice). A spike only learns, so it does not count. |
| `T07` | error | The design references something that does not exist: a component or an ADR naming a requirement, component or evidence, or an ADR naming another ADR. |
| `T09` | error | A debt entry is inconsistent with its component, origin or paying slice (a feature, fix or refactor slice that touches its component). |
| `T10` | error | A slice pays a debt entry that does not point back at it (unless its audit says it did not pay it). |
| `T12` | error | An id is duplicated, or a file name does not match its id. |
| `T13` | error | A slice audit references unknown decisions or debt, or debt with the wrong origin. |
| `T14` | error | A slice was planned against a blueprint revision that does not exist yet. |
| `T16` | error | A closed work slice changed no test files although its test policy is required. |
| `T17` | error | A change request is marked applied but the design revision has not risen since it was opened. |
| `L01` | error | A slice has a phase while it is not in progress. |
| `L02` | error | The audit commits of a strict slice are not ordered red before green. |
| `L06` | error | The phase of a slice does not belong to its mode (build is for light slices, red and green for strict ones). |
| `L03` | error | `active.json` is missing or does not match the slice in progress. |
| `L04` | error | More than one slice is in progress. |
| `L07` | error | A slice says it started under a list of `.sddpp/autonomy.yaml` that does not have it, or that another person handed over; or a debt says it was written down under a list that does not have its slice, or is about security. As a warning: one that is no longer small. |
| `L05` | error | A debt entry is marked paid but its paying slice is not done. |
| `B01` | error | A slice exceeded the production-code budget without a recorded reason. |
| `B02` | warning | A slice still to be built is estimated over the production-code budget. |
| `M01` | error | A slice mutation score is below the blueprint gate without a recorded reason. |
| `C01` | error | An audit commit does not exist in this clone. A squash or a rebase leaves it out of the main branch; `refs/pp/<slice>` keeps it ([standards](standards.md#git-branches-merges-and-squashes)). (`ppc check-git`) |
| `C02` | error | A green, refactor or structural commit touches a test file. (`ppc check-git`) |
| `C03` | error | A red commit touches production code. (`ppc check-git`) |
| `C04` | error | The audit `production_lines` or `test_lines` do not match what the commits changed. (`ppc check-git`) |
| `C05` | error | The red commit is not an ancestor of the green commit. (`ppc check-git`) |
| `C06` | error | A test file changed between the approved red commit (`red_approved_at`, which `ppc approve-red` writes; for a slice approved before it existed, the last commit the audit lists as red) and the end of the slice, whether or not the audit lists the commit that changed it. A test that came in with another closed slice does not count: every commit that touched it is in that slice's audit, and no merge edited it, unless the person approved the tests of that slice, a strict one, with the merge in. The tests this slice wrote before its approval always count, and so does everything in a slice with no `started_at`. (`ppc check-git`) |
| `C07` | error | The test script in `package.json` changed between the approved red commit and the end of the slice. (`ppc check-git`) |
| `C08` | error | A commit of a slice changes the design (`.architect/`), or the design changed while the slice was in progress (from `started_at` to its end) and no change request raised the blueprint's revision. The design is read-only for a build: open a change request. Naming `app.check` (`ppc app-check`) and a redraw that was due when the slice began are not changes. |
| `C09` | error | A commit of a slice changes files that belong to a component the slice does not list. Needs `paths` on the components of the blueprint; tests, documentation and files no component claims are free. |
| `C10` | error | A commit whose subject names the slice and a kind that can change code (`build(SL-001): ...`, also `red`, `green`, `refactor`, `structural`) changes hand-written files and is not in the slice's audit. Commits that change only bookkeeping or generated files, and others such as `chore(SL-001)`, do not count. C06 catches the same omission for test files, between the red commit and the end. |
| `C11` | warning | A commit of a slice changes source code (by extension: `.ts`, `.py`, `.sql`, `.css` and the like) in a folder that no component's `paths` claim. Files at the root, documentation, data, workflows and tests are left out. Opt-in like `C09`: nothing when no component declares `paths`. A heuristic, so `ppc finish` does not refuse a close over it. |
| `C12` | error | An audited commit is listed under a kind its subject does not name for the slice: a `red` commit is `red(SL-…)`, a `green` one `green(SL-…)`, and so on (`structural` may also be `refactor(SL-…)`; `docs` is not read). The kind comes from the commit, not from the audit. Only slices with `started_at`: the ones closed before it existed were not asked to name their commits so. |
| `C13` | error | A `fix` slice in the light cycle changes production code before a commit that adds the test reproducing the bug and no production code. Read only for slices with `started_at`, and not when its `## Reproduction` says `not reproduced yet`. That the test failed is not something git shows. |
| `C14` | error | Once a slice has started (the earliest `started_at`), a commit changes `.architect/blueprint.yaml` without raising its `revision`, or raises it with nothing a person decided behind it: a change request `accepted` or `applied`, with `decided_by`, opened at the revision before, or at an earlier one if no earlier commit had marked it applied, and each request stands behind one revision only; or a cut in `additions.yaml` (`decision: cut`, `decided_by`) that the commit carried out. `ppc start` refuses a slice while this fires, and `ppc finish` refuses a close. Read along the first parent; nothing for projects whose slices have no `started_at`. |
| `C15` | error | A commit moves an existing slice to a newer `blueprint_revision` without the signature `ppc reread` writes for that revision (`reread_by`, `reread_revision`). A slice is known by its id, whatever its file is called. Putting the old revision back, or signing, settles it. Read along the first parent, from the commit that added `.sddpp/ppc-version`; nothing for projects without that file. |
| `C16` | error | A commit named `chore(SL-…): close slice` says a slice is closed, and its record says it is not (`ppc finish` refused, or never ran). Read against the record as it is now: closing the slice settles it, without rewriting history. Not reported for a dropped slice, nor for one whose tests a person reopened after that commit. (`ppc check-git`) |
| `C17` | error / warning | The approved tests of a closed strict slice changed on its way to the main branch: in a merge settled by hand (a conflict, or a result git alone would not give), or in a commit no slice answers for. An error while the slice is not in the main branch, where `ppc change-tests` reopens it; a warning once it is there, until the file changes again. What git merges alone is left out, and so is a merge that was in when the person approved the tests of a strict slice. Only the tests the slice itself wrote before its approval. Not read after a squash, nor for a slice built on the main branch itself. (`ppc check-git`) |
| `A01` | error / warning | An ADR lacks a required section (error when accepted, warning otherwise). |
| `W01` | warning | A work slice does not state what it leaves out of scope. |
| `W02` | warning | Evidence has expired and must be re-checked. |
| `W03` | warning | Unfinished slices were planned against an older blueprint revision. One warning for all of them, naming the slices. |
| `W04` | warning | A slice has many acceptance criteria and probably needs splitting. |
| `W05` | warning | A quality attribute is not referenced by any live slice, so nothing plans to deliver or verify it. |
| `W06` | warning | A closed work slice changed no test files and no test debt entry is recorded about it, under an optional test policy. |
| `W07` | warning | The first slice of a capability does not reach every component the design gives that capability (`justified_by`). A spike may prove a risk first. |
| `W08` | warning | An unfinished slice depends on a slice it shares no component with, so the dependency may be only the planning order. |
| `W09` | warning | An open debt entry was to be paid by a slice that closed without paying it, and no slice is to pay it now. |
| `W10` | warning | The project declares a command that measures its quality targets (the experience standard), and a slice closed after that did not record, in its audit, what it measured against a performance or usability target it names. |
| `W11` | warning | A slice closed after a tool was adopted for a role it called for, and its audit (`tools`, written by `ppc finish` from the record the hook keeps) says that none of the role's tools was used with no `reason`, or has no account of it. It reads the audit and never the local record of uses, because the record is not in git and CI has none; `used: null` (nothing recorded for the slice) is not judged. |
| `W12` | warning | A `fix` slice still to be built has no `## Reproduction` section, or it lacks `Severity:`, `Seen by:` or `How to reproduce:` (`not reproduced yet` is an honest value). Closed and dropped slices were built before the rule, or not at all, and are not checked. |
| `W13` | warning | A component declares `contracts` (globs of the files that state its data contracts: an OpenAPI file, a JSON Schema, the migrations), one of its slices has closed, and no file in git matches one of the globs. Git is asked only when some component declares `contracts`; outside a git repository nothing is said. |
| `W14` | warning | A component declares no `paths`, and one of its slices has closed. Without `paths`, `C09` cannot tell a slice that changes the component's files without listing it. Before a slice of it closes nothing is said: where its files will live may not be known yet. |
| `X01` | warning / error | An addition is still undecided (a warning while the design is drafted, an error once slices exist). |
| `X02` | error | A cut addition was applied but something that only it justified is still in the design, and no accepted change request brought it back. |
| `X03` | error | A cut addition was applied but the non-goal it becomes is not among the non-goals, and no accepted change request brought it back. |
| `X04` | warning / error | An addition was decided to be cut but the cut was not applied (a warning while drafting, an error once slices exist). |
| `X05` | error | An addition points at something that does not exist (a design id, another addition it overlaps, or the accepted change request that brought it back), or its id is duplicated. |
| `R01` | error | A review is of a capability the design does not have. |
| `R02` | error | A finding a review lists is not in the debt register, or that entry does not name this review as its origin. |
| `S01` | warning | A standard (security, observability, git, CI, experience, code review) is undecided, or there is no standards file. Always a warning: `later` is a valid answer. The optional `production` standard never causes it. |
| `S02` | warning | A standard decided `later` has a trigger that has now happened (a remote, a CI configuration, a component of a kind), so it should be decided again. The question offers to wait for the next thing instead (`ci`: a CI configuration; `observability`, `security`: a component of another kind), so it is not asked at every run. |
| `S03` | warning | Security, observability or experience is adopted and the design has no quality attribute of that kind (`security`, `operability`, `usability`); a change request puts it in the design. |
| `S04` | warning | The experience standard is adopted, a slice closed against a performance or usability target, and no command that measures is declared: the targets are declared, not measured. A person can decide that none does (`measure_declined`), and `S04` stops. |
| `K01` | error | A role in the tools file is not one pp-suite knows, or is listed twice, or has the same tool twice. |
| `V01` | error | A maturity file names a component the design does not have, or is not named after its component (`.sddpp/maturity/<component>.yaml`). It lists a candidate twice, or a candidate in a file that another component owns (the most specific `paths` pattern wins). Or it was written under a rubric version newer than this `ppc`. |
| `K02` | warning | A role decided `later` has a trigger that has now happened (the design gets a component of that kind), so it should be decided again. |
| `K03` | warning | The tools file exists, a role applies to a slice that is not closed (by the kinds of its components, its screens and the standards adopted), and the role has no decision. Only the roles that pp-suite asks about. One warning per role, naming the slices. |
| `U01` | warning | The design has a frontend component and no interface document (`.architect/ui.md`); `/pp-design ui` writes it. |
| `U02` | error | A capability the design puts in a frontend component (`justified_by`) has no screen in the interface document. |
| `U03` | error | The interface document lacks a section a builder reads: Navigation, Flows, States, Visual system, Accessibility, Sizes. |
| `U04` | error | A screen names a capability or a file (its mockup or image) that does not exist. |
| `U05` | warning | A screen's mockup is not approved, or it (or its image) changed after a person approved it (`ppc approve SCR-NN` records the hash). |
| `U06` | warning, error for an unknown screen | An unfinished work slice on a frontend component names no screen (`screens`), or names a screen that does not exist. |
| `U07` | warning | Slices build to screens and the interface document names no command that opens the real app (`app.check`). |
| `U08` | warning | A slice still to be built names a screen whose approved mockup must be redrawn first (`redraw_before` in `ui.md`, a sentence saying what the mockup does not draw). `ppc next` then asks the agent to redraw instead of offering the approval, and the slice's card says so. Quiet once the mockup changed (`U05` asks again). |

Cross-reference rules run only when `blueprint.yaml` itself is valid, since everything else points at it.

### Checking audits against git

`ppc validate` reads the audit as written. `ppc check-git` makes it a fact, by reading the real history
of the repository the project lives in, for every slice that has an audit:

- every listed commit exists (`C01`);
- a `green`, `refactor` or `structural` commit changes no test file (`C02`): tests are locked after the red
  phase, refactoring included. If a test has to change, a person reopens the red phase (`ppc change-tests`);
- a `red` commit changes no production code (`C03`);
- `production_lines` and `test_lines` equal the lines added plus deleted, in hand-written production code and
  in test files, across the listed commits; renames count as a delete plus an add and binary files as zero
  (`C04`). Contract bookkeeping (`.sddpp/`, `.architect/`), generated lockfiles (`package-lock.json`, `uv.lock`, `Cargo.lock` and
  the other well-known names) and the globs in `budgets.generated_paths` (for a lock the project writes itself, such as `models.lock.json`,
  or a cache folder; `*` stays inside one folder and `**` crosses folders) are neither measured nor checked, and mutation testing
  leaves them out. Documentation (`.md`, `.markdown`, `.rst`, `.adoc`) that no
  component claims in its `paths` is not production code either, and `ppc finish` reports its lines apart; an audit written before 2026-12-30,
  which counted it, stays valid. **Only `production_lines` counts against the budget** (`max_slice_production_lines` in the
  blueprint): a slice may carry large tests, but then `test_lines` tells the reviewer how much there is to read;
- a test file is one whose path has a well-known name (`tests/`, `*.test.*`, `*.spec.*`, `test_*` and the like) or matches a glob of
  `test_paths` in the blueprint, for a project that names its tests another way (`e2e/**`, `**/*.feature`). The globs are added to the
  fixed names, never in their place. `ppc` copies them to `active.json` when a slice starts, and again when a change request changes
  them, so the guard locks the same files;
- the first `red` commit is an ancestor of the first `green` commit (`C05`);
- no test file and no `test` script in `package.json` changed between the approved red commit and the end of the slice, whether
  or not the audit lists the commit (`C06`, `C07`); for the test files, what other closed slices' audits account for is left out, except on
  the tests the slice itself had approved;
- after a strict slice closes, no merge settled by hand and no loose commit changes its approved tests before it reaches the main branch
  (`C17`), whoever joins it: `ppc parallel finish`, a person, or a pull request;
- a listed commit changes nothing under `.architect/`, and the design at the end of the slice is the design at `started_at` unless a
  change request raised its revision (`C08`); no listed commit changes a file of a component the slice does not list (`C09`, when
  components declare `paths`);
- a commit named for the slice (`build(SL-…)`, `red(SL-…)`, ...) that changes hand-written code is in the audit (`C10`);
- a commit changes no source code in a folder that no component claims (`C11`, a warning);
- each audited commit's kind is the one its subject names for the slice (`C12`);
- a light-cycle `fix` commits the test that reproduces its bug before any production code (`C13`);
- once a slice has started, the blueprint changes only by a revision a person decided (`C14`).

### Mode: light and strict

The blueprint may set `default_mode` (`light` or `strict`; absent means strict) and a slice may set `mode`. `ppc start`
writes the mode it applied into the slice, so changing the default later does not rewrite history.

- **Strict** (red → green → refactor): `red_approved_by` is required from green on; `L02` requires the red commit before
  the green one; the guard and `C02`, `C06`, `C07` keep the approved tests unchanged.
- **Light** (`build`): one phase, no human approval of tests, no lock. A done light slice needs no `red_approved_by`.
  Its commits are `build`. `ppc approve-red` and `ppc refactor` refuse it.
- `L06` checks that the phase belongs to the mode. A slice with no `mode` anywhere is checked as strict.

### High-risk slices

A slice may carry `risk: { of: [money], reason: "a card charged twice" }`, with `of` from `money`, `permissions`, `personal-data`, `data-loss` and
`calculations`. `/pp-plan` proposes it, the card shows it, and the person approves it with the slice. There is no other level: without the field, a slice
is like any other. It changes two questions and blocks nothing:

- **At the approval**, when the slice would follow the light cycle, the same question offers strict (recommended) and light. `ppc approve <id> --mode
  <light|strict>` writes the one they pick.
- **Before the close**, mutation testing. The project decides once, with `ppc ask mutation` (the optional standard `mutation`): `ppc next` asks when the
  first high-risk slice is planned. After a yes it runs without another question; with nothing decided, `ppc ask <id> --mutation` offers it for that
  slice, with the reason and how long the last run took; after a no it is not brought up. It is not offered when the project has a mutation gate,
  which runs by itself, nor when ppc cannot run it; then it says so. `ppc finish` records the score of the last `ppc mutation --slice <id>` if nothing but the project's records changed since, and says when
  there was no such run. The last run is kept in git's own folder.

No rule checks that a slice that touches money says so.

### Test policy

The blueprint may set `test_policy`, and a slice may override it. Default: `optional`, as in Spec Kit.

| Policy | A work slice closed with no test files |
|---|---|
| `required` | `ppc finish` refuses it, and `T16` is an error if the audit says so anyway. |
| `optional` | It closes, and `ppc finish` **proposes a debt entry of kind `test`** in the register of the slice's first component, for a person to decide with `ppc approve-debt`. `W06` warns if the audit shows no tests and no such entry exists, whatever its status. |
| `none` | It closes and nothing is proposed. |

"No tests" is measured from git (`test_lines` in the audit), never taken from the agent's own count. The policy
applies to skeleton, feature and fix slices; a refactor changes no behavior and a spike leaves no code. `ppc overview`
shows how many closed slices changed tests. The strict cycle (red tests first, approval, lock) always produces tests, so
the policy matters most in the light mode, where nothing else forces tests to exist.

### The tests at the close

When a person has recorded the command that runs all the tests (`ppc ask test`), `ppc finish` runs it in the slice's folder and goes by how
it ends: exit 0 is a pass, anything else is not, and neither is a run of more than 60 minutes. It runs after the checks that are cheap to
refuse and before the mutation gate, for every slice but a spike. The audit keeps `suite: { command, passed, seconds }`; the agent cannot
supply it. What the command printed goes to a log in git's own folder, because it may hold a secret. The command gets `PP_SLICE`,
`PP_MAIN_FOLDER` and `PP_FOLDER_NUMBER` (empty outside a folder `ppc parallel start` made).

When it does not pass, the slice does not close, unless a person says so with a reason: `ppc finish --tests-reason`, put to them by
`ppc ask <slice> --tests-reason`. The audit keeps the reason in `suite_override_reason`, and the close needs a debt entry of kind `test` that
names the failing tests: the same answer approves it. `ppc` knows how the command ended and not which tests failed, so it asks at any failure,
an old one included. `ppc release` does not call a slice closed that way ready.

With no command recorded, the audit input may carry the agent's own count, `suite: { command, failed }`. `ppc finish` then says that it did not
run the tests, and names the question that records the command. `check-git` does not run the tests again; the project's CI does
([standards](standards.md)).

### Mutation gate (optional)

If the blueprint sets `budgets.min_mutation_score`, `ppc finish` runs [mutation testing](mutation-testing.md) on the
production files the slice's commits changed, and records the score in the audit. A lower score is refused,
with the surviving mutants listed, unless a human records `mutation_override_reason` (`M01` checks the
result later). The score is measured by `ppc`; the caller cannot supply it. Without the setting, the score
stays `null`, unless a person had it measured before the close ([high-risk slices](#high-risk-slices)). `ppc mutation (--files a,b | --slice SL-NNN)` runs the same measure on demand and prints the
score and the survivors without changing the project. A tool that is there and
does not finish refuses the close, and so does a missing Stryker; for a language whose tool is not in the project, the close goes on and its
audit gets a deviation that says it was not measured. What each language needs is in [mutation testing](mutation-testing.md).

What counts as a test file is defined once, by [`test-path-cases.json`](../contract/v0.1/test-path-cases.json);
the Python guard and `ppc` are both tested against it.

## What the contract does not check yet

- That `tests_added` is true, and that a stored `mutation_score` is the one the tool would give today:
  `finish` measures it, but `check-git` does not re-run mutation testing (it takes minutes), so an audit edited
  by hand could claim a better score. With `close-ci` the CI measures it again and shows both scores.
- That an approval was given by a real person: `approved_by` is a name, not a signature.
- That the commits listed in an audit are *all* the commits of the slice. `C06` and `C07` read the tests and the
  `test` script across the whole range, and `C10` finds a commit named for the slice that the audit left out; a commit with
  another name is still not seen by the other rules.
