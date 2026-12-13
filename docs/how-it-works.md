# How it works

Status: this describes the **intended** flow. What exists today is marked in the [roadmap](../ROADMAP.md);
command names are provisional.

```
 IDEA ──► ARCHITECT.PP ────────────────► SDD.PP ───────────────────────────► CODE
          interview, stack, rules        vertical slices, TDD, debt, audit
               ▲                                   │
               └────── change request ─────────────┘
```

## You type `/pp`

Everything below is the engine. The person types one thing in the chat, `/pp`, and the assistant goes on by itself until the next
decision is the person's. `/pp` reads `ppc next --json` and, by what is next: runs the skill of the agent's step (`/pp-build`,
`/pp-audit`, `/pp-change`, ...) or a plain `ppc` command and reads `ppc next` again; for a decision, it shows it in plain words with the
files to read as links (`ppc show`), says in one line per option what happens if it is picked, asks it in the question panel
(`ppc ask`), carries out the choice and goes on. It stops when the person picked no command, when something fails or is refused, when a
slice was closed, and when nothing is left; before stopping it asks the decisions that wait, and it ends with two lines. `/pp SL-022`
decides the id named, even when `ppc next` names another. Every other skill that meets a decision (a change request opened while
building, the debt of an audit, the approval of the slices just planned) asks it the same way, from the same text
(`sdd-pp/shared/when-the-person-decides.md`); none sends the person to a terminal.

The commands a person can type are short, in the style of Spec Kit's: `/pp-design`, `/pp-standards`, `/pp-tools`, `/pp-experience`, `/pp-plan`, `/pp-build`, `/pp-check`,
**Claude Code commands only the person can type.** Some of Claude Code's own commands help the flow and cannot be run by the
agent: `/clear`, `/compact`, `/rewind` and the like are typed by the person. `ppc next` suggests one when the project's state says it
helps, under "In Claude Code (you type it):" and in `suggest` of `--json`, never in the steps `/pp` runs; `/pp` says each in a line
at the end. Today there is one: right after a slice is closed (the newest commit is `chore(SL-…): close slice` and no slice is in
progress), `/clear`, because the slice's record is in `.sddpp/` and git and the session start shows the state again. The session start
itself leaves the suggestions out, so a session that just began is not told to clear itself. After `/rewind`, which restores the
files Claude edited but not git, `.sddpp/active.json` or what `ppc` wrote, `/pp` reads `ppc next` again before anything else.
Two were considered and left out (2026-12-11): `/verify`, because `ppc finish` already asks a slice with screens for its
`ui_check`; and `/run-skill-generator`, because Claude Code's own `/run`, now a [step](#steps) of every slice with screens, already
recommends it in its report when the project has no skill of its own for launching the app (seen in the text of Claude Code 2.1.345).
Status: tested through `ppc next` and the session start on a real repository; whether the person follows the suggestion is not
measured.

**The project rules stay current.** The block in `CLAUDE.md` is what every session loads, and `ppc constitution` generates it from
the design, the standards, the tools and pp-suite's own text. `ppc next` and the session start generate it again in memory and compare
it with the text between the markers: no dates, no stored hashes, no model. When it differs (the design moved to a new revision, a
standard or a tool was decided, pp-suite was updated, someone edited inside the markers) or is missing, the first step is
`ppc constitution`, which `/pp` runs like any plain command; text outside the markers is never compared or touched. A design with
errors is left out, since the errors come first. Status: tested, end to end on a real repository; not seen in a session.

**What a compaction keeps.** When Claude Code compacts a long conversation (by itself, or on `/compact`), a `PreCompact` hook's output
becomes the instructions of the summary. pp-suite's (`precompact.py`, which runs `ppc session --compact`) asks the summary to keep the
slice in progress, its phase and file, which acceptance criteria are met, its out of scope, what failed, and the person's decisions that
are not yet in a file; to name files instead of copying them; and never to record an approval the person did not give. It always exits 0,
so it never blocks a compaction, and says nothing outside a pp-suite project. After the compaction the session start shows `ppc next`
again. Spec Kit cannot register this hook (its events have no compaction), so `ppc init` writes it into `.claude/settings.json` itself,
merged with what is there; Spec Kit's own merge keeps it, because it only touches the entries it tagged. Status: tested (the merge
keeps Spec Kit's hooks even when they are written after the plan), installed against Spec Kit v1.5.0 in a scratch project, kept
after Spec Kit removed and re-added an extension, and run there with a slice in progress. **Not seen in a real compaction**: what
the summary keeps is not checked.

The commands a person can type are short, in the style of Spec Kit's: `/pp-design`, `/pp-standards`, `/pp-tools`, `/pp-experience`, `/pp-plan`, `/pp-build`, `/pp-check`,
`/pp-audit`, `/pp-maturity`, `/pp-change`, and `/pp-red`, `/pp-green`, `/pp-refactor` for the strict cycle. `ppc init` writes them from the extension
command files and removes the long names Spec Kit gives them (`/speckit-sddpp-cycle-build` and the like). The names follow Spec
Kit's, so that someone who knows Spec Kit or OpenSpec finds their way:

| Command | Closest in Spec Kit | Closest in OpenSpec |
|---|---|---|
| `/pp` | — | — |
| `/pp-design` | `/speckit-specify` | `/openspec-explore` |
| `/pp-standards` | — | — |
| `/pp-tools` | — | — |
| `/pp-experience` | — | — |
| `/pp-plan` | `/speckit-plan`, `/speckit-tasks` | `/openspec-propose` |
| `/pp-build` | `/speckit-implement` | `/openspec-apply-change` |
| `/pp-check` | `/speckit-converge` | `/openspec-verify-change` |
| `/pp-audit` | — | `/openspec-archive-change` |
| `/pp-change` | — | — |
| `/pp-red`, `/pp-green`, `/pp-refactor` | — | — |

Before 2026-11-12 these were `/speckit-architect-pp-handoff` and `-apply-cuts` (now `/pp-design`), `/speckit-sddpp-cycle-slices`
(`/pp-plan`), `-build` and `-prompts` (`/pp-build`), `-clarify`, `-analyze`, `-converge` (`/pp-check`), `-audit`, `-red`, `-green`,
`-refactor` and `/speckit-architect-pp-apply-change` (`/pp-change`). `ppc init --apply --update` replaces them in a project.

`/pp-design`, `/pp-plan` and `/pp-change` run at high effort (`effort: high` in the skill), since a mistake in a design or a plan is
paid for by every later slice; the rest run at the session's effort. Claude Code applies a skill's `effort` when the model invokes it
(2.1.295); it does not apply a skill's `model`, so none is set. Whether high effort makes these better is not measured.

**What counts as a person deciding.** The option of the panel that carries a decision out ends with the exact command it stands for
(`Yes, approve it — ppc approve SL-001`). When the person picks it, a hook (`record_answer.py`) writes the answer into
`.sddpp/answers.jsonl`; the guard then lets exactly that command through, once, if the answer came from the same session and is less
than half an hour old, and marks it used. Without such an answer the guard behaves as before (Claude Code's own confirmation in the
modes where that was tried, a block in the others). The agent cannot write the ledger or send the panel a question that already
has its answers. Several approvals in one command need one answer each.

**A mention is not an approval, and not a write.** The guard looks at what a command does, and sets aside only text that nothing can run:
what `cat` copies from a quoted heredoc, the words of a `git commit -m` message with no `$`, backtick or backslash, and, for the ledger,
a redirection to another plain path (`grep x .sddpp/answers.jsonl > /tmp/out`). Everything else is still read as it was: a pipe, `sh -c`,
a second command after `&&` or `;`, a target that is a variable or a glob, an interpreter that opens the file. Text that merely
names an approval inside `echo`, `grep` or a `sh -c` string is still refused (a person runs it, or writes the note with the editor's file
tool), because from the words alone a note and a command cannot be told apart. Each exception has a test that fails without it and a test
for the ways round it.

Status: the recorder, the guard and `ppc ask` are tested, including that the label commands `ppc ask` prints are exactly what the
guard accepts, and the recorder and guard were run through Spec Kit's real event dispatcher. In the first real project the owner
clicked through the whole flow: six panel answers in its ledger were consumed by the exact command they named, with no second prompt
(slice approvals and debt decisions; [report](first-real-project-report.md)). Not tried: pressing No on Claude Code's own
confirmation, the bypass mode, and `/pp` going on by itself in an interactive session (checked only without interaction, where the
panel is not available and it asked in the chat). It is a guard rail for an agent that cooperates, not a security
boundary: an agent that can edit `.claude/settings.json` could register a hook that writes the ledger.

## Per project

| Step | You | The AI |
|---|---|---|
| **1. Design** (The Architect) | Answer the interview, confirm the architecture | Proposes stack, data model, API, what is out of scope, risks |
| **2. Hand-off** (`/pp-design`) | Review `.architect/`; decide each addition the tool made (`ppc decide-addition`) | Converts the blueprint to the contract, drops its step plan, flags additions; `ppc constitution` then writes the project rules into `CLAUDE.md` |
| **2b. Interface** (`/pp-design ui`, when the design has a frontend) | Answer a short interview (tone, density, sizes, accessibility, a reference); **approve each screen's mockup** (`ppc approve SCR-NN`). Run it again whenever you want to change the interface; once slices exist, the change goes through a change request | Writes `.architect/ui.md` (screens tied to capabilities, navigation, flows, states, visual system, contrast of every pair, sizes) and one HTML mockup per screen, following pp-suite's design guide and any design skills you have installed; offers three capture tools if none is installed |
| **3. Slices** (`/pp-plan`) | **Approve the list** of slices before it is written, then approve each slice to start (`ppc approve-slice`) | Splits the design into thin vertical slices that fit the production-code budget, each with its "out of scope" |
| **4. Build** (per slice, `/pp-build`) | Nothing (optionally, read the tests) | Tests and code together in one session, small commits; a slice on the interface names its `screens` and is built to their approved mockups. The strict cycle (red tests you approve, then locked green) is an option per slice |
| **5. Close** (`/pp-audit`) | Review the audit and, for a slice with screens, the screenshots of the real app next to the mockups; decide the proposed debt and which slice pays it (`ppc approve DEBT-… --pay-in SL-…`) | Opens the real app for a slice with screens (`ui_check`), records debt and deviations, and says for each debt the slice was to pay whether it paid it; `ppc finish` measures the size from git |
| **6. Design changes** | Decide (`ppc decide-change`) | If a slice finds the design wrong, it opens a change request; Architect.PP revises the design |

Three optional reviews, all by a model: `/pp-check clarify` (what is unclear before building), `/pp-check analyze` (read-only: contradictions and vague criteria the rules cannot see) and `/pp-check converge` (read-only, before the audit: did the code do only what the slice promised). A fourth, only when the person asks or after Claude Code moves to a new model: `/pp-check prompt-audit` runs `/claude-api prompt-audit` on the project's own `CLAUDE.md`, skills and agents (never on what pp-suite writes there, which is regenerated) and changes only the lines the person approves.

Before each task the agent offers to prepare its prompts (`/pp-build prompts`): the limits of that slice, from the design.

## Two cycles: light and strict

A work slice follows one of two cycles. The blueprint's `default_mode` sets it (absent means strict, so projects
written before the light mode behave as they did), and a slice can set its own `mode`. `ppc start` records the mode it
applied in the slice.

| | Light | Strict |
|---|---|---|
| Phases | `build` | `red` → `green` (→ `refactor`) |
| Who writes tests | The agent, together with the code, in one session | A separate step writes failing tests first |
| A person reads the tests before the code | No | Yes: `ppc approve-red` |
| Tests locked while the code is written | No | Yes (the guard, `C02`, `C06`, `C07`) |
| Test policy (`required`, `optional`, `none`) | Applies at `ppc finish` | Applies too |
| Mutation gate, budget, debt, audit | Same | Same |
| Commit kinds | `build` | `red`, `green`, `refactor` |
| Cost seen so far | Not measured | 2.5 times a plain prompt in experiment 1 |

What the light cycle gives up is the lock: an agent that changes a test to make it pass leaves no trace until a person
reads the diff. What still protects the project is the test policy, the optional mutation gate, the size budget and the
audit. Whether that is enough is untested; the strict cycle stays available per slice for work where it is not.

## The slice cycle, as commands

The engine behind `/pp`; a person rarely types these. Each command either changes the project or refuses and leaves it untouched. `--by` defaults to the git `user.name` everywhere.

| Command | Who runs it | What it does |
|---|---|---|
| `ppc approve [<id>] [--accept <reason> \| --drop [--reason <why>] \| --pay-in <slice>]` | **a human** | The short form of the three approvals below. A slice id approves it to start, or its red tests when it is in progress in red; a `DEBT-` id decides the debt (a proposed one, or an open one to accept or drop), and `--pay-in` approves it into the slice that pays it in the same step; an `SCR-` id approves a screen's mockup and records its hash; with no id it takes the one decision that is waiting and refuses to guess when there are several. `--accept`, `--drop`, `--reason` and `--pay-in` are for a debt entry: on anything else the command is refused rather than approving |
| `ppc show <id>` | anyone | The card of what is being decided, in plain words: a slice (does, does not, checked by, waits for, the debt it pays, and the open debt in its components by cost of waiting, asking about the medium and high ones), its red tests, a debt entry or a change request. It ends with the files to read, as links (the slice, its red tests or the audit input; the debt register; the change request and the parts of the design it would change). While a slice is in progress its card also lists **Existing files**: the code its components already have (from git, without tests, generated files or bookkeeping), each with the map's description when it has one, up to 25 and then by folder, so the agent reuses before it writes; `ppc show <slice> --files` lists them all |
| `ppc ask <id> [--budget-reason <why>] [--mutation-reason <why>] [--pay-in <slice>]` | anyone | The question for the panel that decides it (with a reason: the exception that lets a slice in progress close, as the exact `ppc finish` command; with `--pay-in`, a proposed debt entry is approved into that slice, or an open one scheduled into it). The question ends with "Why:", built from the model: what a tool role is for and which slices call for it; what waiting costs and when a debt falls due (from its `cost_of_delay` and `trigger`), and, with `--pay-in`, that the slice can pay it only if that can be met while it is built; the problem a change request answers; what approving a slice, its red tests or a mockup locks; what a glance or a review is for. The standards questions carry their recommendation and its reason instead. Every option says what happens if it is picked: the options that carry out the decision end with the exact command. A debt option that accepts records the fixed reason "accepted in the panel"; one that drops, "dropped in the panel"; a change request that is rejected, "rejected in the panel" (the panel cannot carry free text; a person who wants their own words gives them to the assistant, which runs `ppc approve DEBT-… --drop --reason "<their words>"` and Claude Code asks them to confirm that command) |
| `ppc help [<command>]`, `ppc <command> --help` | anyone | The usage, or only the lines of that command; it does nothing else. Every command lists the options it takes and **refuses any other** (exit 2, nothing done) |
| `ppc next --json` | anyone | The same next step as data, for the `/pp` skill: `kind` is `decision`, `human-step`, `agent-step`, `run` or `none` |
| `ppc reread (--all \| <slice>...)` | **a human** | Says the person read what changed in the design since those slices were planned; sets their `blueprint_revision` to the current one, which clears `W03`. `ppc show reread` lists the change requests applied since. Only unfinished slices that are behind |
| `ppc glance <slice> [--skip] [--by <name>]` | **a human** | Says the person looked at what a closed slice built, as a user would meet it (`--skip`: they will not). Records who and when in the slice; never holds anything up. See [standards](standards.md#experience-the-fifth-standard) |
| `ppc approve-slice <slice> [--by <name>]` | **a human** | `planned` → `ready`. The only way a slice becomes ready to start |
| `ppc start <slice>` | anyone | `ready` → in progress, in the red phase (strict) or the build phase (light), and records the mode. Refuses a slice that is not approved, has unfinished dependencies, or when another slice is in progress. A refactor slice whose debt is all test debt starts with its tests open (`tests_open`) |
| `ppc stop <slice>` | anyone | Undoes a start: a slice in progress with no commits of its own goes back to `ready` |
| `ppc shortcuts <slice> [--json]` | anyone | The `shortcut: <limit>, <when to upgrade>` comments the slice's commits added and are still in the code, with the limit and the trigger of each; `--propose-debt [--only <file:line>,...]`, after the person picked them at the audit, writes one proposed debt entry per component (origin `shortcut`) ([tools](tools.md#ponytail-the-known-tool-for-lean-code-2026-12-13)) |
| `ppc touches <slice> <file>...` | anyone | Before code is written: the components those files belong to (by the components' `paths`) that the slice does not list; it says so when no component declares paths |
| `ppc widen <slice> --component <id>` | **a human** | Adds a component the design has to a slice still to be built, without a design change (`ppc ask <slice> --add-component <id>` puts it in the panel) |
| `ppc approve-red --by <name>` | **a human** | Strict only. Approves the committed red tests and enters green. Refuses if code is uncommitted |
| `ppc approve-debt <DEBT-ID> --by <name> [--accept <reason> \| --drop [--reason <why>]]` | **a human** | Decides on a debt entry the AI proposed: `open` (default), `accepted` (with a reason) or `dropped` (optionally with the reason, stored as `dropped_reason`) |
| `ppc refactor` | anyone | Strict only. green → refactor (tests stay locked) |
| `ppc finish <slice> --audit <file>` | anyone; **a human** to add `--budget-reason` or `--mutation-reason` | Closes the slice. The sizes (production and test lines) are **measured from git**, then the result is validated and checked against git; if anything is off, nothing changes. A refactor or fix slice also marks the debt it pays as `paid`. A slice that pays debt says in its audit input what it paid (`debt_paid`) and what not and why (`debt_unpaid`); a feature slice must account for every entry. Unpaid debt is open again, and `ppc next` and `W09` ask which slice pays it now |
| `ppc mutation (--files a,b \| --slice <id>)` | anyone | Mutation-tests those files (or a finished slice's files) and prints the score and the mutants the tests missed. Changes nothing |
| `ppc rubric [screen\|api\|cli\|docs]` | anyone | The criteria a review applies, each with the page it comes from and the words it uses, or marked as pp-suite's own. See [standards](standards.md#experience-the-fifth-standard) |
| `ppc review (<CAP-id> \| --project) --mode guide\|explain\|delegate [--surface cli,docs] [--by <name>]` | **a human** | Opens a review of a complete capability or of the whole project, in the way the person chose; writes `.sddpp/reviews/RV-NNN-*.md`. `/pp-experience` carries it out |
| `ppc guide <RV-id>` | anyone | The guide for someone other than the builder to try what a review covered: what to ask them to do, what to watch for, and no number of people assumed |
| `ppc outside <RV-id> [--skip] [--note <text>] [--by <name>]` | **a human** | Says someone other than the builder tried it, or that it will not happen; records who and when in the review. Never holds anything up |
| `ppc standards` | anyone | Security, observability, git, CI and experience: what was decided, or what is recommended from the design and the repository, and why. See [standards](standards.md) |
| `ppc decide-standard <standard> (--adopt <choice> [--details <text>] \| --later --trigger <what> \| --not-needed --reason <why>)`, or `--accept-recommended`; for `experience` also `--measure <command>`, `--tools <a,b>`, `--add-tool <name>` | **a person**, through the panel (`ppc ask standards`, `ppc ask <standard>`) | Records how the project handles that standard in `.sddpp/standards.yaml`; a change keeps the earlier answer in its history |
| `ppc additions` | anyone | The additions in plain words: what needs you first, then what a recommendation settles, with cost, what is lost and how hard it is to add later |
| `ppc decide-addition --accept-recommended [--but-cut <ids>] [--but-keep <ids> --reason <why>]`, or `<ADD-ID>... (--keep --reason <why> \| --cut)`; `--by` defaults to the git `user.name` | **a person**; an assistant may run it for what the person told it in the conversation | Keeps or cuts something the design contains that the person did not ask for (`.architect/additions.yaml`). The first form settles every group whose members were recommended the same way and decides the ones you name, in one command. Cutting records the decision; carrying it out in the design is a separate step. See [scope review](scope-review.md) |
| `ppc validate --design` | anyone | Judges only the design (`.architect/`) with the rules that concern it, before any slice or debt register exists. Used to check the hand-off |
| `ppc status` | anyone | What is in progress |
| `ppc next` | anyone | Whose turn it is (human, agent or anyone) and the exact command to run, from the slice's phase and the git history. Also lists what else waits for a person and which slices are blocked. Before the design exists (pp-suite installed, `.architect/` empty) it points at The Architect's interview and the hand-off. A light-cycle slice whose tests are required and whose `build(<id>)` commits hold no test file is still offered the build, not the audit. Panel answers in `.sddpp/answers.jsonl` that chose a decision still waiting and that no command used are listed under "Answered in the panel but not carried out", as still valid (under 30 minutes) or expired |
| `ppc asked [--json]` | anyone | How the person's side went, in numbers, read from `.sddpp/answers.jsonl` (git-ignored) and the slices; it writes nothing. Panel answers by what they did (a command the guard let through, one it never matched, an option that carries out nothing, the person's own words), the questions answered in their own words, answers per closed slice over the days closes are dated, glances looked at, skipped and waiting with their days, and slices over the budget with their estimate beside what was measured. The recorder notes an answer that names no command with its `kind` (`option`, `own-words`, or `unknown` when the panel sent no options) and no `command`, so the guard never matches it; the person's own words are never kept, only that they were theirs. Answers recorded before 2026-11-23 name a command only |
| `ppc schedule-debt DEBT-ID --slice SL-NNN` | anyone | Assigns an approved (open) debt to a planned feature, fix or refactor slice that touches its component, and lists it in the slice's `pays`; closing that slice marks it paid. A scheduled debt moves to another slice the same way while its first slice has not started. For a fix slice already done (it paid the debt before anyone recorded it) the debt is marked paid at once |
| `ppc change-request (--slice ... \| --standard ... \| --design) --problem ... --proposal ... (--component ... \| --adr ... \| --qa ... \| --budgets)` | anyone | A slice asks for a design change, or so does an adopted standard whose gap the design must close (`--standard observability`, which needs nothing else named), or the design itself when nobody was building (`--design`); `--budgets` is for a change to the budgets or generated-file globs, which belong to no component. Records the revision it was opened at |
| `ppc decide-change CR-NNNN --accept \| --reject --reason ... --by <name>` | **a human** | Accepts or rejects it |
| `ppc apply-change CR-NNNN` | anyone | Marks an accepted request applied, once the design revision rose and the constitution is current |
| `ppc constitution [--check]` | anyone | Writes the short block of project rules (under 2,000 characters, nothing copied from the design) into `CLAUDE.md` |
| `ppc session` | the hook | Prints the state for the start of a session; first a warning when the guard is registered but its script is missing (the dispatcher then fails open) (what `ppc next` says, including "no design yet" in a project that is set up); silent where pp-suite is not installed. Claude Code adds it to the conversation |
| `ppc init [--apply] [--shim]` | anyone | Checks the machine and project against pinned versions; sets them up. It adds `.sddpp/uses.jsonl` and `.sddpp/answers.jsonl` to `.gitignore`: one names the MCP servers a person uses, the other holds each panel question, the option chosen and the Claude Code session id, and the guard reads it on this machine only. When the answers file is already in git, the report says so with `git rm --cached .sddpp/answers.jsonl` (found in the first real project, where it was in 100 commits) |
| `ppc prompt [<slice>] [--task <t>]` | anyone | Writes the system, negative and (when it applies) design prompt for one task under `.sddpp/prompts/`. Offered files: edit or ignore them; it will not overwrite without `--force` |
| `ppc overview` | anyone | One screen: slices by status, progress per capability, debt per component, contract problems |
| `ppc map [--stdout]` | anyone | The project as a picture, read from the design and the slices (nothing is inferred from the code): components with their dependencies, state and debt, capabilities and the components they reach, screens and their approval. Writes `.sddpp/map/map.md`, mermaid diagrams that GitHub draws; the same files give the same text. `--stdout` prints it and writes nothing. `--html` also draws the interactive map with [Floorplan](https://github.com/haydenschmitty/floorplan), adopted unmodified ([THIRD_PARTY.md](../THIRD_PARTY.md)): the design's components become its parts, so no AI guesses them; its scan reads the real files and imports; capabilities become its tour and flows, and the slice closed last is its recent work. Written to `floorplan/index.html` at the root, where Floorplan's own tools expect it, in a folder that ignores itself in git; `--open` draws it too and shows it in the browser (it used to write only `map.md`, F-T22). With the map on, `ppc show` ends every decision's card with the map as a link, and every skill that puts a decision to the person gives it, saying which components the decision touches (F-T19). It says how many files have a description. `node floorplan/serve.mjs` turns on its Ask bar (Claude Code CLI, read-only tools, your own account) |
| `ppc map --describe` | the agent | Draws the map, then lists the files with no name or description, or whose code changed since they were described (`review`), and the worksheets to write them from (what each file defines and who uses it); the agent fills the description files it names following Floorplan's guide, and `ppc map --html` draws them. Once a map exists, it is redrawn with Floorplan's `refresh.mjs`, which carries descriptions over to moved files, drops those of deleted ones and flags those whose exports or routes changed |
| `ppc map --on --descriptions <shared\|clone> [--open]` / `--off` | anyone; where the descriptions live is **the person's** choice | Puts the map in the flow; it is off by default, and the setting is `.sddpp/map/settings.json`, shared by the team. `--on` without `--descriptions` turns nothing on: it explains both places and recommends one (shared when the project has a remote), and `/pp` asks the person. While it is on, the map is redrawn without anyone asking: when a slice closes (`ppc finish`; a map that fails is a warning, never a reopened slice), and at the session start, in the background, when it is behind (another commit, another design or another closed slice since it was drawn: pulls, merges and fixes outside a slice included). `ppc next`, `ppc next --json` (`map`: `stale`, `descriptions`) and the session start give the page's link; `/pp` redraws a map that is behind and rewrites descriptions flagged for review. With `--open` the browser opens it when a slice closes, never in CI or without a display |
| `ppc map --descriptions <shared\|clone>` | **a person** | Changes where the descriptions live. Shared: in `.sddpp/map/descriptions/`, in git, one file for each described file (`files/<path>.json`) or route (`routes/<hash>.json`), so two branches that describe different files of the same component merge without a conflict; only entries with a description are shared, never the empty skeletons. The agent still writes in `floorplan/descriptions/`: each drawing first copies what it wrote there since the last drawing to the shared files, puts them in Floorplan's shape (one JSON per component), and splits them back after it, so the moves, deletions and review flags of Floorplan's refresh reach git. A shared file a merge left broken is named in a warning, left out of the map and never deleted; writing that description again settles it. Descriptions kept in the earlier shape (one JSON per component in that folder) are split on the next drawing. Switching to shared keeps what was written. Per clone: in `floorplan/descriptions/`, out of git |

**What `ppc map` writes, and where.** It changes nothing git tracks except its own record, and never writes over the
project's files. The markdown map and the setting go in `.sddpp/map/` (`map.md`, `settings.json`), committed with the
rest of the bookkeeping, and the shared descriptions too when the person chose them (`.sddpp/map/descriptions/`). The interactive map goes in `floorplan/` at the root, because Floorplan's own tools expect it
there (its Ask server takes the folder above it as the codebase, and its describe step writes only there); that folder
ignores itself in git, so `git status` never shows it. If the project already has a `floorplan/` of its own (files git
tracks, or files that are not a map), `ppc` refuses and writes nothing in it. To hide the folder in VS Code, add
`"files.exclude": { "floorplan": true }` to your settings.

Approvals are human-only. The guard stops the agent from running `ppc approve-*` unless the person chose that command in the panel, and blocks it from writing any
field that records a human decision into `.sddpp/`; in the default, accept-edits and auto permission modes
Claude Code shows the person the exact command and asks, and if nobody answers the command does not run ([spike](ask-spike.md) and [probe](ask-panel-probe.md): a person saw the dialog in the VS Code extension, in auto mode, and pressed Yes; pressing No was not tried). In any other mode the guard blocks and the person runs the command in a terminal (the CLI
also takes it after `!`; the VS Code extension has no `!`). Like the test lock, this stops an agent that
cooperates; it is not a security boundary.

One exception, by the owner's decision (2026-10-30): `ppc decide-addition`. What a person tells the assistant in the conversation
about the additions counts as permission, so the guard lets the assistant run that command; the project rules tell it to run it only
for what the person said. Nothing checks that it was said, and nothing in `additions.yaml` records whether the person or the
assistant typed it. Writing a decision into the file by hand stays blocked.

## Steps

Claude Code ships commands the model can run itself: `/code-review` (bugs in a diff), `/simplify` (cleanups, no bug hunting),
`/run` (opens the real app) and `/claude-api build-eval` (an eval for code that calls a language model). They are steps of the cycle, not tools a person chooses among, so they are rows of one table
(`tools/ppc/src/steps.mjs`) instead of tool roles (decided 2026-12-11). Each row says in which phase it runs and for which slices:

| Step | Phase | Runs for |
|---|---|---|
| `/claude-api build-eval` | build | the slice touches a component with `calls_llm: true` in the design, and is not a spike |
| `/simplify` | audit | the `code-review` standard is `full`, and the slice is a skeleton, feature, fix or refactor |
| `/pp-maturity changed` | audit | a component of the slice has a maturity file (someone graded it), and the slice is a skeleton, feature or fix; pp-suite's own command, see [maturity](maturity.md) |
| `/code-review low` | audit | the `code-review` standard is `light` or `full`, and the slice is a skeleton, feature or fix |
| `/run` | audit | the slice builds screens |

The slice's card (`ppc show <id>`) lists the steps that apply under "Steps", and `ppc next --json` gives them as `steps` for the
slice in progress; `/pp-build` runs the build steps and `/pp-audit` the audit steps. The [code-review standard](standards.md#code-review-the-sixth-standard) turns
the review rows off (`none`) or on; there is nothing else to configure. At the close `ppc finish` writes into the audit whether
each step ran (`steps`, `used` true or false), from the same record the tools are counted from (`.sddpp/uses.jsonl`), and null
when nothing was recorded for the slice. No rule makes a step mandatory: a step skipped on purpose is a deviation in words. The
`max` and `ultra` levels of `/code-review` never run from the flow. Whether these steps find what the tests miss is not measured.

## Where things live

Everything is files in the repository, so a session can end and the next one picks up from `ppc next`
and the slice files. See [contract-v0.1.md](contract-v0.1.md) for the layout.

## Other kinds of work

- **Existing project:** `/architect-brownfield` maps the repo first; slices start with characterization
  tests of the current behavior.
- **A bug:** a `fix` slice that starts from a test reproducing it; no design phase. Its `## Reproduction` section holds the severity
  (`critical`, `high`, `medium`, `low`), who or what saw it and the steps (or `not reproduced yet`); `/pp-build` writes the test first
  and watches it fail, and says in the audit how; `/pp-check analyze` reads for the section. All three are instructions to the agent, not rules
  of `ppc validate`.
- **Exploring an idea:** a `spike`: time-boxed, no TDD, thrown away; only its `outcome` is kept.

## What enforces what

| Property | Enforced by | Strength |
|---|---|---|
| Tests are not edited during GREEN | The guard (`PreToolUse` hook) | A guard rail: stops a cooperating agent only |
| Tests were not edited during GREEN | `ppc check-git`, in CI | The real check, read from git history |
| Traceability and lifecycle rules | `ppc validate`, in CI | Mechanical |
| Human approvals | `approved_by` fields, checked for presence | A record, not a signature |
| `CLAUDE.md` follows the design and the standards | `ppc next` and the session start compare the block with a fresh rendering, and put `ppc constitution` first | Mechanical; it relies on the agent running the step |
