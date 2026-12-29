# How it works

What this page describes exists and has tests. Each section says what has been seen in a real session and what has not;
[the roadmap](../ROADMAP.md) has the status item by item. For a first session, read [how to use it](how-to-use.md); for every
command, [commands](commands.md).

```
 IDEA ──► ARCHITECT.PP ────────────────► SDD.PP ───────────────────────────► CODE
          interview, stack, rules        vertical slices, TDD, debt, audit
               ▲                                   │
               └────── change request ─────────────┘
```

## One loop, not a team of agents

`/pp` is a single agent loop in your own Claude Code session. It reads what is next, does it, and reads again. No model
decides who goes next: `ppc next` does, in plain code, from the files and the git history. There is no router and no
specialist agent for design, build or audit; one context window goes through all of them.

What the agent should not have to remember, and must not be left to choose, is kept outside the conversation:

| Where it lives | What it holds | In pp-suite |
|---|---|---|
| **Skills** | The order of the steps and the judgement of each phase | `/pp-design`, `/pp-plan`, `/pp-build`, `/pp-audit`, and the rest ([commands](commands.md)) |
| **Tools** | Rules that must answer the same way every time, and the gates a person opens | `ppc`: `validate`, `check-git`, `approve`, `finish`, `next` |
| **Hooks** | What must happen every time, whether or not the agent remembers | The test-lock guard, the recorder of panel answers, the session start, the compaction note |
| **Files and git** | The state of the project, so a session can end and the next one pick up | `.architect/` (the design), `.sddpp/` (slices, debt, change requests, standards), the commits |

This is the shape Anthropic's guide [Building agents: when to fold subagents into your main agent loop](https://claude.com/es/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)
recommends: steps in skills, hard constraints and approval gates in tools, and a subagent kept only where measured context
overload, work in parallel or a check from the outside justifies it. That guide is a vendor's advice about its own platform,
and its figures are anecdotes without a published method. pp-suite is built the same way; **we have not measured that one loop
does better than several agents**.

Two choices follow the same idea. A slice divides the work by **what the project does** (a capability, end to end), not by
layer or by team; the layered build plan of The Architect is dropped for that reason. And the one place a second agent is used
is a check from the outside: `/pp-experience delegate` hands a review of the finished work to a fresh subagent, because a
session that did not build it reads it as a stranger would. That prompt is written and has not been run on a real project yet.

## A worked example

The repository has a fictional project, `examples/todo-app`, planned but not built. These are real outputs, run from the
root of this repository. The first thing `ppc next` says is to write the project rules, because the example has no `CLAUDE.md`.

```
$ node tools/ppc/bin/ppc.mjs next examples/todo-app
SL-001 "Deployable end-to-end skeleton" is approved and ready.

Next:
  [agent] CLAUDE.md has no project rules block: write it
      ppc constitution
  [anyone] Start it (red phase)
      ppc start SL-001

Also waiting for a person:
  [human] Decide on proposed debt DEBT-BE-001: The task list is returned in full, without pagination
      ppc approve DEBT-BE-001

1 thing waits for your look (1 tool decision); none holds the work up. See them, oldest first:
      ppc inbox

Design changes:
  [human] Decide on change request CR-0001: Define the maximum title length (raised by SL-004)
      ppc decide-change CR-0001 --accept|--reject

Blocked:
  SL-002 waits for SL-001
  SL-003 waits for SL-002
  ...
```

Each line says whose turn it is: `[agent]` and `[anyone]` are steps `/pp` runs by itself; `[human]` is a decision that is
yours. `ppc overview` shows where the project stands:

```
$ node tools/ppc/bin/ppc.mjs overview examples/todo-app
Todo App (blueprint revision 1)

8 slices · planned 7 · ready 1 · in progress 0 · done 0

Capabilities:
  CAP-001 Create and list tasks (must): 0/2 done
  CAP-002 Complete tasks (must): 0/1 done
  ...
Technical debt by component:
  frontend: proposed 0 · open 0 · scheduled 1 · paid 0
  backend: proposed 1 · open 0 · scheduled 0 · paid 0
  ...
Contract: 0 error(s), 0 warning(s)
```

When a decision is yours, `/pp` turns it into a question in the panel. This is what `ppc ask DEBT-BE-001` builds for the debt
above: the question ends with **why** it matters now, and every option says what happens if you pick it.

> What do we do with DEBT-BE-001 "The task list is returned in full, without pagination"? Why: Waiting costs low: QA-001 assumes
> at most 1000 tasks, which a full response handles comfortably. It falls due: When the stored task count passes 1000, or p95
> latency of create-then-list exceeds 200 ms.

| Option | What happens |
|---|---|
| Pay it later (`ppc approve DEBT-BE-001`) | Open debt: it stays on the list, to be scheduled and paid |
| Live with it (`... --accept "accepted in the panel"`) | Accepted for good: it is recorded and will not be paid |
| Drop it (`... --drop --reason "dropped in the panel"`) | Discarded: it was not a real debt |
| Not yet | Nothing is decided; it waits for you |

The option you pick carries the exact command; a hook lets that one command through, once ([what counts as a person
deciding](#what-counts-as-a-person-deciding)). The card of a slice, `ppc show SL-001`, says in plain words what it does, what
it does **not** do, and how it will be checked:

```
SL-001  Deployable end-to-end skeleton
  Kind:            skeleton
  Does:            The thinnest path that touches every layer: the frontend asks the backend for its health, and the
                   backend asks the database. [...]
  Does not:
      - Any task behavior. This slice only proves the layers are wired together.
      - Authentication, styling and error pages.
  Checked by:
      - AC-1: Given the system is running, when the health endpoint is requested, then it answers 200 and reports the database as reachable.
      - AC-2: Given a change is pushed, when CI runs, then it executes the unit tests, the architecture tests and `ppc validate`.
```

(The card was shortened here; `ppc show` also lists the standards and the steps that apply.)

## You type `/pp`

This section is the engine. The person types one thing in the chat, `/pp`, and the assistant goes on by itself until the next
decision is the person's. `/pp` reads `ppc next --json` and, by what is next: runs the skill of the agent's step (`/pp-build`,
`/pp-audit`, `/pp-change`, ...) or a plain `ppc` command and reads `ppc next` again; for a decision, it shows it in plain words with the
files to read as links (`ppc show`), says in one line per option what happens if it is picked, asks it in the question panel
(`ppc ask`), carries out the choice and goes on. It stops when the person picked no command, when something fails or is refused, when a
slice was closed, and when nothing is left; before stopping it asks the decisions that wait, and it ends with two lines. `/pp SL-022`
decides the id named, even when `ppc next` names another. Every other skill that meets a decision (a change request opened while
building, the debt of an audit, the approval of the slices just planned) asks it the same way, from the same text
(`sdd-pp/shared/when-the-person-decides.md`); none sends the person to a terminal.

### Claude Code commands only the person can type

Some of Claude Code's own commands help the flow and cannot be run by the
agent: `/clear`, `/compact`, `/rewind` and the like are typed by the person. `ppc next` suggests one when the project's state says it
helps, under "In Claude Code (you type it):" and in `suggest` of `--json`, never in the steps `/pp` runs; `/pp` says each in a line
at the end. Today there is one: right after a slice is closed (the newest commit is `chore(SL-…): close slice`, or the
merge of its branch, and no slice is in progress), `/clear`, because the slice's record is in `.sddpp/` and git and the session start shows the state again. The session start
itself leaves the suggestions out, so a session that just began is not told to clear itself. After `/rewind`, which restores the
files Claude edited but not git, `.sddpp/active.json` or what `ppc` wrote, `/pp` reads `ppc next` again before anything else.
Status: tested through `ppc next` and the session start on a real repository; whether the person follows the suggestion is not
measured.

### The project rules stay current

The block in `CLAUDE.md` is what every session loads, and `ppc constitution` generates it from
the design, the standards, the tools and pp-suite's own text. `ppc next` and the session start generate it again in memory and compare
it with the text between the markers: no dates, no stored hashes, no model. When it differs (the design moved to a new revision, a
standard or a tool was decided, pp-suite was updated, someone edited inside the markers) or is missing, the first step is
`ppc constitution`, which `/pp` runs like any plain command; text outside the markers is never compared or touched. A design with
errors is left out, since the errors come first. Status: tested, end to end on a real repository; not seen in a session.

### What a compaction keeps

When Claude Code compacts a long conversation (by itself, or on `/compact`), a `PreCompact` hook's output
becomes the instructions of the summary. pp-suite's (`precompact.py`, which runs `ppc session --compact`) asks the summary to keep the
slice in progress, its phase and file, which acceptance criteria are met, its out of scope, what failed, and the person's decisions that
are not yet in a file; to name files instead of copying them; and never to record an approval the person did not give. It always exits 0,
so it never blocks a compaction, and says nothing outside a pp-suite project. After the compaction the session start shows `ppc next`
again. Spec Kit cannot register this hook (its events have no compaction), so `ppc init` writes it into `.claude/settings.json` itself,
merged with what is there; Spec Kit's own merge keeps it, because it only touches the entries it tagged. Status: tested (the merge
keeps Spec Kit's hooks even when they are written after the plan), installed against Spec Kit v1.5.0 in a scratch project, kept
after Spec Kit removed and re-added an extension, and run there with a slice in progress. Seen in one
real compaction (2026-12-28, `/compact` in a session that had moved into a worktree): the instructions named the slice of that
worktree, since this hook and the session start read the checkout the session is in. **What the summary keeps is not checked.**

### Which ppc a project runs

`.sddpp/ppc-version` holds one commit of pp-suite, and every `ppc` command in that project runs that commit, so a new rule, or a new way
of counting lines, does not reach audits that are already closed. `ppc init --apply` writes the file and makes the copy it needs, in
`~/.local/share/pp-suite/<commit>` (a clone of the local pp-suite and `npm ci`). `ppc init --apply --update` moves the project to the
commit pp-suite is at, together with the guard and the skills, as one diff to review.

- `ppc init` and the help are always the current pp-suite's. Everything else is the pinned one's.
- When the machine has no copy, `ppc` refuses and names the command that makes it (`ppc init --copy`). It never runs another version
  instead. At the start of a session the hook shows that message.
- `ppc init` refuses to pin a pp-suite that has uncommitted code, because no commit is that code.
- A project with no such file runs whatever is checked out in pp-suite, as before.
- The guard refuses the agent's writes to the file: an older commit would drop the rules added since.
- The CI workflow `ppc init` writes reads the same file, so that commit must be on GitHub.
- Old copies are not removed: another project may use them. Delete a folder by hand when none does.

Status: tested; the copy was also made for real, with `npm ci`, in a scratch home directory.

### What counts as a person deciding

The option of the panel that carries a decision out ends with the exact command it stands for
(`Yes, approve it — ppc approve SL-001`). When the person picks it, a hook (`record_answer.py`) writes the answer into
`.sddpp/answers.jsonl`; the guard then lets exactly that command through, once, if the answer came from the same session and is less
than half an hour old, and marks it used. Without such an answer the guard behaves as before (Claude Code's own confirmation in the
modes where that was tried, a block in the others). The agent cannot write the ledger or send the panel a question that already
has its answers. Several approvals in one command need one answer each.

### A mention is not an approval, and not a write

The guard looks at what a command does, and sets aside only text that nothing can run:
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
boundary: while a slice is in progress the guard refuses edits to `.claude/settings.json` and to the installed hooks, but between
slices, or with a write the guard does not recognise, an agent could register a hook that writes the ledger.

### Approvals are human-only

The guard stops the agent from running `ppc approve-*` unless the person chose that command in the panel, and blocks it from writing any
field that records a human decision into `.sddpp/`; in the default, accept-edits and auto permission modes
Claude Code shows the person the exact command and asks, and if nobody answers the command does not run ([spike](ask-spike.md) and [probe](ask-panel-probe.md): a person saw the dialog in the VS Code extension, in auto mode, and pressed Yes; pressing No was not tried). In any other mode the guard blocks and the person runs the command in a terminal (the CLI
also takes it after `!`; the VS Code extension has no `!`). Like the test lock, this stops an agent that
cooperates; it is not a security boundary.

One exception, by the owner's decision (2026-10-30): `ppc decide-addition`. What a person tells the assistant in the conversation
about the additions counts as permission, so the guard lets the assistant run that command; the project rules tell it to run it only
for what the person said. Nothing checks that it was said, and nothing in `additions.yaml` records whether the person or the
assistant typed it. Writing a decision into the file by hand stays blocked.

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

## Practices

How a phase does its work is not fixed in the skills: each one runs `ppc practices --for <phase>` and follows what it prints, which is the
project's own way, else the person's, else pp-suite's default. A person changes one by saying so in the chat. What protects the work (the
approvals, the locked tests, the test policy) stays in the skills and in `ppc`. See [practices](practices.md).

## Where things live

Everything is files in the repository, so a session can end and the next one picks up from `ppc next`
and the slice files. See [contract-v0.1.md](contract-v0.1.md) for the layout.

## Other kinds of work

- **Existing project:** `/architect-brownfield` maps the repo first; slices start with characterization
  tests of the current behavior.
- **A bug:** a `fix` slice that starts from a test reproducing it; no design phase. Its `## Reproduction` section holds the severity
  (`critical`, `high`, `medium`, `low`), who or what saw it and the steps (or `not reproduced yet`); `/pp-build` writes the test first
  and watches it fail, commits it on its own before any production code, and says in the audit how it failed; `/pp-check analyze` reads for
  the section. The order of the commits is checked (`C13`, in the light cycle); that the test failed, and the rest, are instructions to
  the agent.
- **Exploring an idea:** a `spike`: time-boxed, no TDD, thrown away; only its `outcome` is kept.

## What enforces what

Each rule is held at one of three levels: a **hook** that refuses the tool call (a guard rail for an agent that cooperates), a
**check** in `ppc` that refuses a transition or fails in CI (the real check, read from files and git), or only the **text** of a
skill. [What enforces each rule](enforcement.md) lists every rule with its level, what holds it, the test that proves it, and the
bypasses that are still open.
