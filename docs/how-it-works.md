# How it works

An agent forgets, gets ahead of itself and says "done" too soon. pp-suite does not ask it to do better: it keeps what matters outside
the conversation, in files, code and hooks.

[How to use it](how-to-use.md) shows what you do. This page explains why it works that way, in the same order: each section answers the
question a step leaves open.

The second half, [in detail](#in-detail), is for whoever wants the mechanism, and says what has been seen in
a real session and what has not. The examples come from the ticket shop of that guide. For every command, read [commands](commands.md);
for the status item by item, [the roadmap](../ROADMAP.md).

```mermaid
flowchart TB
    Y([You]) <-->|panel and chat| A[The agent<br/>skills say how to work]
    A -->|asks what is next, closes slices| P[ppc<br/>code that checks and refuses]
    A -->|every command and edit| H[Hooks<br/>stop what is not allowed]
    P <--> F[(Files and git<br/>.architect and .sddpp)]
    H -.->|let through what you chose| P
```

| Piece | Its job | Why it is not left to the agent's memory |
|---|---|---|
| **Files and git** | Hold the design, the slices, the debt and your decisions | A conversation ends; a file does not |
| **`ppc`** | Says what comes next, and refuses what does not add up | Code gives the same answer every time |
| **Hooks** | Stop an edit or an approval that is not the agent's to make | They run whether or not the agent remembers |
| **Skills** | Say how each phase is done | Judgement is needed there, so it stays with the agent |

---

## Prepare and design

### What it adds to your project

*Behind [step 1](how-to-use.md#step-1-install-pp-suite).*

| Folder or file | What it holds |
|---|---|
| `.architect/` | The design. It is empty until step 3 |
| `.sddpp/` | Slices, debt, design changes, rules and practices |
| `.claude/` | The `/pp` commands, the hooks, and a setting that keeps Claude Code from signing the commits and pull requests |
| `.specify/` | Spec Kit, which installs the extensions and runs most of the hooks |
| A block in `CLAUDE.md` | The project's rules, which every session reads. It is written after the design exists |

It is all text in your repository, so you can read it, review it and undo it with git. The project also notes
[which version of pp-suite it uses](#which-ppc-a-project-runs), so an update never changes it by surprise.

### What a design contains

*Behind [step 2](how-to-use.md#step-2-tell-your-idea).*

- **What it must do**, as capabilities: "choose tickets", "pay by card".
- **What it will not do.** It is the part that saves the most work.
- **Its parts**, and which may use which. In the shop the pages use the shop's logic, and only that logic uses the database.
- **How good it has to be**, as targets that can be checked: "places sold beyond the concert's places: 0".
- **The decisions**, each with its reason, so that nobody argues them again without knowing why.

It does not contain code or a list of steps. Code in a plan has to be reviewed twice, and steps go out of date. The interview's file does
have steps, and they are dropped when it becomes the design.

### Why additions are flagged

*Behind [step 3](how-to-use.md#step-3-keep-what-you-asked-for).*

A useful extra and an unwanted one look the same inside a finished design. So each addition goes to its own list, `additions.yaml`, with
its cost and how hard it would be to add later. The decision is yours because the agent cannot know what you would miss.

### Why the screens come before the code

*Behind [step 4](how-to-use.md#step-4-approve-the-screens).*

Changing a drawing takes a sentence. Changing a built screen means changing its code and its tests too. The approval also gives everyone
the same reference: a slice names the screens it builds, and at the close the agent opens the real app and compares it with the mockup.

Each approval covers **one exact version** of the page. If the page changes, it is asked again.

### What holds a rule up

*Behind [step 5](how-to-use.md#step-5-choose-the-rules-and-the-tools).*

Writing a rule down does not make it happen. pp-suite holds each one at one of three levels:

| Level | What it does | Example |
|---|---|---|
| **A hook** | Refuses the action at that moment | The agent cannot edit a test you approved |
| **A check in `ppc`** | Refuses to go on, or fails later in CI | A slice over its size limit does not close without your yes |
| **Text** | The agent reads it and follows it | How test names are written |

The first two do not depend on the agent's memory. The third does. If a hook cannot start, Claude Code goes on without it; `ppc init`
reports the known case, a hook that depends on the project's `.venv`. [What enforces each rule](enforcement.md) lists them all, with the
known ways around them.

---

## Build

### Why vertical slices

*Behind [step 6](how-to-use.md#step-6-split-it-into-slices).*

A **vertical** slice crosses everything it needs, from the screen to the database. The other way is to build by layers: first all the
database, then all the logic, then all the screens.

| | By layers | By vertical slices |
|---|---|---|
| **When can you try it?** | At the end | After each slice |
| **When does a design error show?** | When the layers meet | In the first slice that touches it |
| **What do you review?** | Code nobody uses yet | Something that works |

The first slice is the **skeleton**: almost no features, but every part connected. In the shop it was an empty page that read from a real
database.

The size limit protects your attention, not the computer's: it is about how much a person can review with care. Tests and documentation do
not count. A document counts only when the design says a component owns it, such as a prompt the product ships.

```mermaid
flowchart LR
    P[Planned] -->|you approve| R[Ready]
    R --> W[In progress:<br/>code and tests]
    W --> C[Close:<br/>review, real app, size]
    C -->|everything adds up| D[Done]
    C -->|too big| Q{You decide}
    Q -->|exception| D
    Q -->|split or shorten| W
    D --> E{You decide<br/>the debt}
```

### One loop, not a team of agents

*Behind [step 7](how-to-use.md#step-7-build-the-first-one).*

`/pp` is a single agent loop in a Claude Code session. It reads what is next, does it, and reads again. No model
decides who goes next: `ppc next` does, in plain code, from the files and the git history. There is no router and no
specialist agent for design, build or audit; one context window takes a slice through all of them.

With several slices at once there are several of these loops, not a team: each has its own slice, folder and locks, and they
do not talk to each other. In the automatic pace, a program, `ppc parallel run`, launches them and joins what is closed. It is
code, not a model: it looks at git and the folders, does one thing, and looks again. What it cannot settle waits for the
person ([the coordinator](parallel-plan.md#par-32-the-coordinator)).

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

The one place a second agent is used is a check from the outside: `/pp-experience delegate` hands a review of the finished work to a fresh subagent, because a
session that did not build it reads it as a stranger would. That prompt is written and has not been run on a real project yet.

### The difference between a bug and a debt

*Behind [step 8](how-to-use.md#step-8-close-it-and-decide-the-debt).*

| | Bug | Technical debt |
|---|---|---|
| **What it is** | It does not do what it should today | It works today and will cost you later |
| **How it shows up** | Someone sees it | The agent finds it while it closes a slice |
| **How it is handled** | A `fix` slice that starts from a test | An entry with its cost and the moment it falls due |
| **What you decide** | When it is fixed | Pay it, live with it or drop it |

An agent can leave debt without saying so, and you find it months later. Here the agent has to write it down before the slice can close, and
only you can say it does not matter.

### Why the pull request opens before the close

*Behind [step 8](how-to-use.md#if-your-project-uses-pull-requests), only with a pull request per slice.*

The usual order is to finish and then open the pull request. But the checks on the server can find something your computer did not, and
once a slice is closed its record is written: a later fix would not be in it. So the pull request opens first, as a draft, and what the
checks ask to fix goes into the record.

The agent may push the slice's branch and open the draft because choosing that rule gave it permission. Merging is not part of it: that is
asked every time. What other people write in the pull request is information for it, not orders. The details are in
[standards](standards.md#a-pull-request-per-slice).

### Firm, not frozen

*Behind [step 9](how-to-use.md#step-9-change-the-design).*

A design nobody respects is useless, and one that cannot change is a trap. So it can change at any time, but **never in silence**:

```mermaid
flowchart LR
    S[Someone sees<br/>a problem] --> CR[Change request:<br/>problem and proposal]
    CR --> Y{You decide}
    Y -->|yes| N[New revision<br/>of the design]
    N --> RR[You confirm that the<br/>planned slices still fit]
    RR --> G[The work goes on]
    Y -->|no| G
    Y -->|not yet| K[It stays in the list]
```

The record answers, months later, the question "why is it like this?". While a slice is being
built, a hook refuses edits to the design until you accept a change request.

---

## Live with it

### Where the state lives

*Behind [step 10](how-to-use.md#step-10-come-back-after-a-pause).*

```mermaid
flowchart TB
    subgraph G[In git: it survives everything]
      A[.architect<br/>the design, the screens, the decisions]
      S[.sddpp<br/>slices, audits, debt, changes, rules]
      C[Commits<br/>the code and who approved what]
    end
    subgraph M[Only on your machine]
      U[Screenshots of the real app]
      L[The log of your panel answers]
    end
    subgraph X[Lost with /clear]
      H[What was only said in the chat]
    end
```

`ppc next` reads the first group and works out the next step. It does not ask the agent, so a new session, a different day or a restarted
computer give the same answer.

### Why the test comes first

*Behind [step 11](how-to-use.md#step-11-fix-a-bug).*

A test written after a fix may pass for the wrong reason. A test that **fails first** shows that it really sees the bug, and it stays in the
project: if a later session breaks the same thing, the test says so.

`ppc` checks in git that the test was committed before the code. That it failed, and how, is something the agent does and writes down; no
check proves it.

A `fix` slice has a `## Reproduction` section with the severity, who saw it and the steps, and it has no design phase unless the design never
said what should happen.

### One session, one state

*Behind [step 13](how-to-use.md#step-13-build-several-slices-at-once).*

Each folder (a git worktree) has its own slice in progress and its own locks. What the two share is git, so pp-suite looks at the other
folders to keep them apart: it does not offer a slice that is open or closed in another one, and it does not give the same number to two
design changes or two debts. This works between folders on the same computer, not between two clones.

It does not join the work for you. Before the audit, the agent brings in the main branch and runs all the tests again, because **git compares
lines, not behavior**: two changes can fit together line by line and still break each other.

A design change crosses folders the same way, through git. The confirmation that a slice still fits is written in that slice's own file, so
`ppc reread` leaves out a slice that is open in another folder: it is confirmed there. In the shop both folders wrote that file, and the two
versions collided, so `ppc` was changed.

**What was tried.** On 2026-12-29 three chats, and later two, built five light slices of a real project, and all five closed. The second
trial showed that fix working. On 2026-12-31 four strict slices and a light one closed in
a small throwaway project, where a program recorded the approvals; the four faults it showed were fixed afterwards, and those fixes have not
been tried with real chats. Not tried: more than three chats, and two people. What went wrong, and what
changed because of it, is in the [plan for parallel work](parallel-plan.md#what-the-trial-with-real-chats-showed).

### What the release check does not know

*Behind [step 14](how-to-use.md#step-14-ask-if-it-can-go-live).*

`ppc release-check` reads your project's files and git. It cannot see a server, a backup or a law. It also says when something was **never
measured** instead of taking it as good: the shop had six quality targets and no command that measured them.

The maturity grade comes from a model that reviews the code against a [checklist](maturity.md), so it is an opinion with criteria, not a
proof.

---

## In detail

## You type `/pp`

The person types one thing in the chat, `/pp`, and the assistant goes on by itself until the next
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
confirmation, and the bypass mode. `/pp` going on by itself in an interactive session was seen on 2026-12-29, building the ticket
shop of [how to use it](how-to-use.md) in auto mode: it went from one decision to the next and stopped when each slice closed. It is a guard rail for an agent that cooperates, not a security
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

### The settings panel

*Behind [step 5](how-to-use.md#step-5-choose-the-rules-and-the-tools).*

`/pp-settings` is a mod of Claude Code: a small program that `ppc init` copies to `.claude/skills/pp-settings/`. It needs Claude Code 2.1.287, or the VS Code
extension 2.1.299, in a folder you trusted. It holds no rule and keeps no copy. It draws what `ppc settings --json` says and saves with one command,
`ppc settings --apply`, which writes everything or nothing.

- **Your click is the decision.** The guard sees what the agent runs, not what a mod runs. So it refuses the agent's `ppc settings --apply`, and any
  write to the folder of the panel. Like the rest of the guard, this is a barrier and not a security boundary.
- **It saves what you saw.** The panel sends a mark of what it read. If another chat changed something since, nothing is saved, the values are
  read again and your changes stay in the panel.
- **A profile never goes over your choice.** Each rule that a profile set says so in its file (`from_profile`). Without that mark the value is yours, and a
  profile changes it only if you ask.
- **Four settings are part of the design**: the cycle, the size limit, whether tests are required and the minimum mutation score. Your *Save* accepts
  the change. `ppc` records it as a change request, raises the revision and writes the project rules again, in a commit of its own. If `blueprint.yaml` or
  `CLAUDE.md` had other changes, the commit is left to you. The review lists the slices already planned: you say that they still fit, or you are
  asked before they start. While a slice is built, or Auto runs, these settings are only shown.
- **Each subject is in one place.** *Work* is how the work moves: who leads, several slices at once, the map. *Areas* has the subjects, from Planning to Monitoring.
  Each one says what it must meet, how Claude does it and what it uses.
- **Instructions are written there**, for this project or for you in every project. They are the [practices](practices.md), in the same files. The review names each
  file that is written or deleted, and a file of the project is left for you to commit.
- **A subject takes several tools.** *Add a tool* lists what you have, what the project already uses and the official catalog of Claude Code, each with what its author
  says of it. It is read on your computer and kept nowhere. Of an MCP server only the name is read, and you say whether it may change things.
- **Deploying and monitoring are set up there too.** *Try it* runs a command that lists errors or alerts once, on your computer, and shows what it reads. The guard refuses it
  to the agent (`ppc settings --try`).
- **It installs a plugin only when you press *Install it***, after showing who made it ([tools](tools.md#installing-one)).

**The limits of Auto** stay on your computer, not in the repository, because they say something about your plan. Claude Code tells the panel how much is used,
after each answer and also when the panel is closed. At the limit it runs `ppc delegate --pause`. Dollars are an estimate at API prices. Nothing watches the limits
when no chat of the project is open, or when the panel cannot load; when pp-suite opens the chats itself, `ppc pace --cost` is the limit that counts.

**What was tried.** On 2026-12-31, in Claude Code 2.1.358: a [trial panel](settings-spike.md) in VS Code and in the terminal, and then the real one in the terminal, where a
weekly limit below the real use paused a list. On 2027-01-01 it was seen in VS Code, and then changed. The version with the
design and the list of tools was used in the terminal: two design settings saved at once, with `ppc check-git` passing. On the same day the areas were used there too, and a plugin of the catalog was installed from one. Then deploying was set up, and a command that lists errors was tried and saved, with made-up errors. The areas have not been seen in VS Code yet, nor with the API, macOS or Windows.

## Two cycles: light and strict

*Behind [step 12](how-to-use.md#step-12-work-your-way).*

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
| `/pp-pr` | audit, last | the `git` standard is `branch-per-slice-pr`, and the slice is not a spike; pp-suite's own command, see [standards](standards.md#a-pull-request-per-slice) |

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

## Optional reviews

All of them are done by a model:

- `/pp-check clarify`: what is unclear, before building.
- `/pp-check analyze` (read-only): contradictions and vague criteria that the rules cannot see.
- `/pp-check converge` (read-only, before the audit): whether the code did only what the slice promised.
- `/pp-check prompt-audit`: only when the person asks, or after Claude Code moves to a new model. It runs `/claude-api prompt-audit` on the
  project's own `CLAUDE.md`, skills and agents, never on what pp-suite writes there, and changes only the lines the person approves.

Before each task the agent offers to prepare its prompts (`/pp-build prompts`): the limits of that slice, from the design.

## Other kinds of work

- **An existing project:** `/architect-brownfield` maps the repository first, and slices start with tests of the current behavior. pp-suite
  has not been tried on one.
- **A project that is one folder of its repository** (`shop/web` next to `shop/api`): open the chats in that folder and use it as any other.
  A file outside it that a commit of a slice changes counts in that slice, and is named `../api/...`; what others change outside does not
  touch the slice's locks. `ppc init` writes the CI file at the top of the repository, where GitHub and GitLab read it, with a job of its own
  for that folder (its commands are tested; not run on GitHub yet). If `.gitlab-ci.yml` exists, you add the job. Uncommitted changes anywhere in the repository stop a slice from starting or closing. Status: tested, not seen in
  a session. Two projects in one repository with slices open at once are not supported in the same working folder: use one folder (git
  worktree) for each.
- **An idea to explore:** a `spike`: time-boxed, no TDD, thrown away; only its `outcome` is kept.
