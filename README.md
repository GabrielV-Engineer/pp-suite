# pp-suite

### Pragmatic and Optimized suite for Spec-Driven Development with AI

[![ci](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![status: pre-alpha](https://img.shields.io/badge/status-pre--alpha-orange.svg)

[Leer en español →](README.es.md)

**Build with AI. Keep the wheel.**

**pp-suite is an open source framework for building projects that have to last with Claude Code.** It brings spec-driven
development (SDD), vertical slices and tests, with strict TDD when you need it, into a single flow that **stays with you for
the whole project: from the idea and the design to every later improvement.** The agent works until a decision is yours, and
code checks the key rules.

**It gives you control and a record of the whole project.** Frontend, backend, data, security, observability, bugs, technical
debt and git are tracked in one place. **Each file can be graded, from prototype to production and beyond, so you know what to
refactor first, and what is pending stays in sight.** The design does not change without your decision, and weeks later you can
still say what was decided, by whom and why.

**It works from day one and adapts to you.** It comes with a ready base for planning, coding, testing and reviewing, so you do
not have to explain to the AI how to work in every project. You change whatever you want: the cycle, the standards, the
practices and the tools. You choose your skills and MCP servers once, and pp-suite tells the agent when to use them.

> **Made for Claude Code, and only for Claude Code.** pp-suite uses Claude Code's hooks and skills to keep the agent
> inside the rules, so it does not work with other coding agents.

## In 30 seconds

- **What it is:** a design step, a build cycle and a small command-line checker (`ppc`) that plug into Claude Code.
- **Who it is for:** a developer who wants an agent to build a real project, not a demo, without losing track of it.
- **What you do:** type **`/pp`** in the chat. The agent goes on by itself until a decision is yours, then asks you in
  a question panel, with one line per option saying what happens if you pick it.

Read next: [how to use it](docs/how-to-use.md) (a first session) · [how it works](docs/how-it-works.md) · [commands](docs/commands.md) · [what enforces each rule](docs/enforcement.md).

## The whole project in sight

| Aspect | How you keep control of it |
|---|---|
| **Progress** | `ppc next` says what comes next and whose turn it is |
| **Frontend** | You approve one mockup per screen; closing a slice takes a check of the real app |
| **Backend and data** | Every component has limits, and a slice that steps outside them is flagged |
| **Security and observability** | You choose the level from the design, and each slice it applies to says at its close whether it was met |
| **Code maturity** | Each file can get a level, `prototype`, `mvp`, `production` or `hardened`, from a [fixed checklist](docs/maturity.md) |
| **Bugs** | A fix starts from a test that reproduces the failure |
| **Technical debt** | Every entry waits for your decision and can be assigned to the slice that pays it |
| **Git** | One branch per slice, if you want, and audits checked against the real commits |
| **Ready for production** | `ppc release-check` says what holds it up, what is worth a look and what it cannot check |

## Make it yours

pp-suite works with its defaults from the first day. Change what does not fit you:

- **Your way of working.** Say "I want integration tests first" and choose whether it applies just this time, to this project
  or to all of yours.
- **Your tools.** Choose once which skill, plugin or MCP server does each job. pp-suite points the agent to it in the slices
  that need it, and records whether it was used.
- **Your level of rigor.** A light cycle, with tests and code together, or strict TDD, with the tests you approved locked.

## Pros and cons

| Pros | Cons |
|---|---|
| You come back weeks later without rebuilding the context | It writes records: about 70% of the commits in the first project |
| Code checks the key rules | Some rules still depend on the agent's judgment |
| You decide in a panel that says what each option does | If you approve without reading, you lose the benefit |
| It brings a ready base that you can change | There are concepts to learn, and it only works with Claude Code |
| A real project was built with it | It is pre-alpha, and only its author has used it |

**For a small, clear change, a good prompt is cheaper.**

## The problem it solves

AI agents write code fast. What goes wrong is not the first hour; it is week two.

- **The agent guesses.** Without a fixed design it invents a stack, a table or an API that nobody asked for.
- **The agent drifts.** It rewrites the design or a rule you relied on, adds features, or weakens a test until it passes.
- **You lose control.** Nobody remembers *why* something was done, the shortcuts are forgotten, and "where are we?" takes
  an afternoon to answer.
- **Or the opposite:** so many documents and steps that reviewing takes longer than writing the code.

pp-suite answers each one with a hook that stops the step or a check that reads git: a design the build cannot edit,
slices with a fence, tests the agent cannot weaken, a debt register, and decisions written next to the work. A few
rules need judgement and are only asked; [what enforces each rule](docs/enforcement.md) says which.

Experienced developers already work this way. In a study of 13 observed and 99 surveyed professionals, they
["retain their agency in software design and implementation"](https://arxiv.org/abs/2512.14012) instead of vibe coding. pp-suite
makes that the default and leaves a record of it.

## What others report, and what pp-suite does about it

| Where it happens | What goes wrong | Reported by | What pp-suite does |
|---|---|---|---|
| Vibe coding, a plain prompt | The agent does more than was asked | Our runs: an ambitious one-sentence request produced 4.6 times the production code and built what the design lists as non-goals; a clear sentence did not ([report](docs/experiment-report-2.md)) | A design the build cannot edit; each slice has a "does not" list |
| Any agent that writes tests | Tests are skipped, faked or deleted to reach green | [Kent Beck](https://www.kentbeck.com/summaries/augmented-coding-beyond-the-vibes/) on agents deleting tests; Böckeler: ["agents still sometimes skipped or faked the red step"](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html) | In the strict cycle the approved tests are locked, and `ppc check-git` reads the history in CI, once the CI standard is `github` or `gitlab`. The light cycle has no lock, and says so |
| Spec-driven, to the letter | Specify all, plan all, build all: the surprise comes at the end | Marmelab: ["SDD reminds me of the Waterfall model"](https://marmelab.com/blog/2025/11/12/spec-driven-development-waterfall-strikes-back) | Design once, lightly; slice 1 runs end to end; a slice that finds the design wrong opens a change request |
| Spec-driven, to the letter | Reviewing costs as much as writing | Marmelab: "review time doubles" when the spec already contains code | The agent writes the records and a person decides: about 50 decisions in the short project. The records were about 70% of the commits, and that cost is real |
| Handing over the wheel | The decisions that matter leave your hands | The study above: professionals keep control of design and implementation | Approvals are a person's, one click in the panel; the agent cannot approve for you |
| A project that outlives the chat | The *why* and the shortcuts are lost | Our first project, one developer | State in files and git; every shortcut is debt a person decides; `ppc next` answers "where are we?" in one line |

This table says what others report. It is not a test of pp-suite; what we measured is [below](#how-it-was-tested-honestly).

## How it works

```
 your idea ─► The Architect ─► design ─► you decide what stays ─► slices ─┬─► build ─► audit ─► you decide the debt
              (interview)      checked   of what was added        planned │
                                  ▲                                         │
                                  └──── "the design is wrong": change request, you decide ◄─┘
```

| Step | You | The agent |
|---|---|---|
| 1. Design | Answer the interview | Researches and proposes a full design: stack, components, data, quality targets, what is out of scope |
| 2. Hand-off | Keep or cut each extra the tool added | Turns it into a checked design and flags what you never asked for |
| 3. Interface | Approve one mockup per screen | Designs screens, states and a visual system with you, when the project has a frontend |
| 4. Slices | Approve the list, then each slice | Proposes thin vertical slices from the design |
| 5. Build | — | Builds one slice, tests and code together, in small commits |
| 6. Close | Decide the debt it recorded | Writes the audit: what changed, what was left out, what is still open |
| 7. Design was wrong | Decide the change | Stops, opens a change request; the design is revised and the affected slices are flagged |

### One loop, not a team of agents

`/pp` is one agent loop in your own session. No model decides who goes next: `ppc next` does, in plain code, from the files
and the git history. What must always happen is a hook, what must answer the same way every time is `ppc`, the order of the
steps is a skill, and the state of the project is files and git, so a session can end and the next one pick up. That is the
shape [Anthropic recommends](https://claude.com/es/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)
for agents: fewer subagents, steps in skills, hard constraints in tools. The only second agent is an optional reviewer of the
finished work, who did not build it. **We have not measured that one loop does better than several agents.**
[More](docs/how-it-works.md#one-loop-not-a-team-of-agents).

### One slice crosses the whole stack

The design names every **component** and its kind: `frontend`, `backend`, `database`, infrastructure or library, with
the files it owns and what it may depend on. That gives the agent and you the same map of the project:

- **Database:** the data model and its rules live in the design. The checker rejects a frontend that talks to the
  database directly, and a build cannot change the design on its own.
- **Backend:** each slice lists the components it touches; before writing code, `ppc touches` names any file that falls
  outside them, so the slice cannot spread quietly into the rest of the system.
- **Frontend:** `.architect/ui.md` holds the screens, their states, the visual system (with the contrast of every color
  pair) and the mockups you approved. Every frontend capability needs a screen, a slice names the screens it builds, and
  it cannot close until its audit says what the real app showed, with screenshots.
- **Status:** `ppc next` says whose turn it is and the exact next command; `ppc status` shows every slice, its phase and
  what waits for you. A capability with no slice is an error, so nothing in the design is silently left unplanned.

So planning is not a separate document that goes stale: the plan *is* the slices, and their state is checked against
the real git history.

## What you get

| You get | How | Evidence |
|---|---|---|
| **A design that stays yours** | The design is checked; during a slice a hook blocks edits to it, and `ppc check-git` catches one that got through; a change goes through a request that you decide | In a side-by-side test, Spec Kit alone rewrote the design and dropped a database rule. pp-suite did not, and a check now catches it ([test](docs/e2e-test-report.md)) |
| **Small pieces that always run** | The first slice is the thinnest system that runs end to end; each next one adds one visible behavior, with a list of what it does **not** do | In controlled runs, an ambitious one-sentence request produced 4.6 times the production code, with features the design excludes; a narrow slice kept it bounded. A clear one-sentence request did as well as the slice, and cost less ([report](docs/experiment-report-2.md)) |
| **Tests the agent cannot weaken** | In the strict cycle, a hook blocks edits to the tests you approved; in every cycle, `ppc check-git` verifies each slice's audit against the real commits | Unit tests for the guard and the checker run on every push |
| **Debt that is not forgotten** | Every shortcut becomes an entry in `.sddpp/debt.yaml`; a person decides it, and it can be scheduled into the slice that pays it | In the short project below, 18 of 34 entries were paid and each of the rest has a decision |
| **Decisions that last** | Approvals, change requests and additions are recorded with who decided and why | A fresh session answered "what do I do now?" without searching |
| **You decide, the agent proposes** | Human-only commands go through a question panel; a hook lets through only the command you picked, once | About 50 decisions in the short project, each one a click |

## A short project with pp-suite

A desktop app for one professional user, from a blank folder to a working first version: a local processing pipeline, a
database, a React interface and a server that lets an AI assistant read the app's data. One developer, Linux, 18 calendar
days. The full account is the [first real project report](docs/first-real-project-report.md). Three things in it show what
the method is for:

- **It stopped instead of improvising.** The hand-off flagged 13 things the design added that nobody had asked for; the
  developer kept 9 and cut 4 in five minutes. The first slice found a real conflict in the design (the strict security policy
  blocked the bridge between interface and backend), the agent opened a change request, and the decision was made and applied in
  six minutes.
- **It decided with numbers.** Before committing to a processing engine, a timeboxed slice measured two candidates on the same
  input: one took 573 s for 46 minutes of audio and met the design's target; the other took 2,350 s and did not.
- **It missed something, and that is in the record.** The real app had not been opened during 23 slices, because every
  interface test used a stand-in for the backend. Using the app found it. The fix went into pp-suite itself: a slice with
  screens now needs the real app opened and captured.

| Results at the first version | |
|---|---|
| Slices done | 34 of 40 planned (6 left for the next version) |
| Code | about 6,500 lines of production code and 6,500 of tests; 560 tests pass, strict type checks clean |
| Design changes | 21 change requests, every one decided by a person, with the reason recorded |
| Technical debt | 34 entries recorded: 18 paid, 13 open, 2 accepted, 1 dropped; none undecided |
| Time | 8 working days, about 15 hours of agent sessions |
| Cost | about **129 USD** at API prices (34 slices, about 3.80 USD per slice) |

**Cost and benefit.** About 70% of the commits were records, not code: plans, audits, debt entries, change requests.
That is the price of the method, and it is real: tokens and minutes. But the agent wrote all of it. The developer made
about 50 decisions in a question panel and never had to write a status report, keep a task list, remember a shortcut or
rebuild why something was done. At any moment `ppc next` answered "where are we?" in one line, and the record
of the project was complete when the version shipped.

## How it was tested, honestly

- **What we measured.** 63 controlled runs in two experiments, a three-way comparison on one change, and the short
  project above. [Experiment 1](docs/experiment-report.md) · [Experiment 2](docs/experiment-report-2.md) ·
  [three-way test](docs/e2e-test-report.md) · [first real project](docs/first-real-project-report.md).
- **What it costs.** On slice-sized tasks, the full strict cycle (red, green, refactor with approvals) matched a plain
  prompt in quality and cost 2.5 times more. A separate small eval of TDD in an agent loop, by Birgitta Böckeler on
  martinfowler.com, found [no clearly discernible quality difference](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html)
  at several times the tokens; it is a different test from ours and a small one, and it points the same way. The short project
  used the light cycle (tests and code together) for every slice; the strict one is worth it for risky slices.
- **What we do not claim.** We have **no controlled evidence that pp-suite writes better code** than a good prompt. What
  it gives you, and what we did see, is control and a record: the design did not move without a decision, the debt was
  tracked and paid, and a long project stayed understandable.
- **What it missed.** In the short project, the process checks passed while the real app did not start. The gates
  measured the process, not the product; using the app is what found it, and it is now a check.
- **Not yet tried:** a second project, a team, another person using it, macOS or Windows.

## The commands

You rarely need more than `/pp`. The others run one phase on purpose.

| Command | What it does |
|---|---|
| `/pp` | The next step, on and on until a decision is yours. `/pp SL-022` decides that one |
| `/pp-design` | Turns The Architect's design into the checked design; `ui` designs the interface with you; `cuts` removes what you cut |
| `/pp-standards` | Decides with you how the project handles security, observability, git, CI, experience and code review at the close: recommended from the design, and "later" is always an answer |
| `/pp-tools` | Proposes, from the skills, plugins and MCP servers you already have, a tool for each role the slices call for (a modern-frontend skill, a database server), and you decide them all in one question |
| `/pp-practices` | Changes how a kind of work is done (tests, code, security, screens...), for this project or for you everywhere ([practices](docs/practices.md)) |
| `/pp-experience` | Carries out a review of what people meet, as a whole, in the way you chose (guide, explain or delegate), and proposes each finding as debt for you to decide |
| `/pp-plan` | Thin vertical slices from the design |
| `/pp-build` | Builds the slice in progress, tests with the code |
| `/pp-check` | Reviews: `clarify`, `analyze` or `converge`; on request, `prompt-audit` of the project's own instructions to Claude |
| `/pp-audit` | Runs the closing steps that apply (`/code-review`, `/run`), records debt and deviations, closes the slice |
| `/pp-maturity` | Has a reviewer that knows nothing of the project answer a checklist about the code of a component, and shows how far each file is from the level the design needs ([maturity](docs/maturity.md)) |
| `/pp-change` | Applies an accepted change to the design |
| `/pp-red`, `/pp-green`, `/pp-refactor` | The strict cycle, when a slice uses it |

In a terminal: `ppc next` (whose turn), `ppc status` (every slice), `ppc validate` (check the project). Every command, and how
they map to Spec Kit and OpenSpec, is in [commands](docs/commands.md).

## Quick start

Needs [Claude Code](https://code.claude.com) (tried with 2.1.345), Node 22+, Python 3, git, and
[Spec Kit](https://github.com/github/spec-kit) at the release in [`install/versions.json`](install/versions.json) (v1.5.0).
Install [The Architect](https://github.com/soyenriquerocha/the-architect), by Enrique Rocha, in Claude Code for the design interview.

```bash
git clone https://github.com/GabrielV-Engineer/pp-suite.git
cd pp-suite/tools/ppc && npm ci && cd ../..

node tools/ppc/bin/ppc.mjs init ~/my-project                  # report only: what is missing
node tools/ppc/bin/ppc.mjs init ~/my-project --apply --shim   # set it up; --shim puts `ppc` on your PATH
```

`init` does not install Spec Kit for you; when it is missing, the report prints the command for the pinned commit.
`--apply` needs a clean git tree, so everything it does shows up as a diff you can review. [Install details](install/README.md).

Then open Claude Code in your project and type `/pp`. With no design yet, it points you to The Architect's interview.
The first session, step by step, is in [how to use it](docs/how-to-use.md).

## Why vertical slices

Writing down what you want before the agent builds it is the heart of spec-driven development, and we keep it. Followed
strictly, it becomes a cascade: specify everything, plan everything, build everything, and find out what was wrong at
the end. Critics call it ["the waterfall striking back"](https://marmelab.com/blog/2025/11/12/spec-driven-development-waterfall-strikes-back.html).

```
 Strict cascade   specify all ─► plan all ─► tasks (foundation first) ─► build all ─► surprises at the end
 pp-suite         design once, lightly ─► slice 1: works end to end ─► slice 2 ─► slice 3 ─► ...
                                              └─ each slice: small, tested, with a "not in scope" list
                                                 and a path back to the design if it was wrong
```

The design is **firm, not frozen**: a slice that finds it wrong stops and asks, a person decides, and the change is on
record.

## Why pp-suite, and not another one

Many tools help you agree with the agent on what to build. **pp-suite also holds that agreement while it is being built.**

- **The design holds under pressure.** Asked to add something the design ruled out, with a deadline and a boss's approval as
  excuses, the agent respected the design in 5 of 5 sessions with pp-suite and in 0 of 5 without it
  ([test](docs/pressure-tests.md); one scenario, one model).
- **The next step does not depend on the model.** Plain code works it out from your files and git.
- **It all comes connected.** Design, slices, tests, debt, code maturity and git are one flow, not parts for you to assemble.

| Project | Its approach | Choose it if… |
|---|---|---|
| **pp-suite** | One flow, with rules checked by code and decisions on record | Your project has to last and you want to stay in control |
| **[Spec Kit](https://github.com/github/spec-kit)** | A toolkit of adaptable processes and templates | You want to assemble your own process or use other agents |
| **[OpenSpec](https://github.com/Fission-AI/OpenSpec)** | Light specs per change, no rigid phases | You want little ceremony, or your project is already under way |
| **[Superpowers](https://github.com/obra/superpowers)** | Skills that trigger on their own, with TDD and subagents | You want the agent to work alone for long stretches |
| **[BMad Method](https://github.com/bmad-code-org/BMAD-METHOD)** | Specialist agents and a process that sizes itself to the work | You want roles such as product, UX and architecture |

From their READMEs, December 2026. We have not measured them against each other, except for
[one test with Spec Kit](docs/e2e-test-report.md).

## Built on

The goal is an agile way of working with AI agents in which the work moves in slices you can see running, tests hold
what is done, the debt is tracked, and decisions are not lost over a long project. Each piece below brings one part of that.
We copy none of their code, except Floorplan's map, adopted unmodified and recorded in [THIRD_PARTY.md](THIRD_PARTY.md); each
can be upgraded on its own. The ideas and the sources behind the method (agile, TDD, technical debt, decision records, the
research quoted above) are in [where the ideas come from](docs/ideas.md).

| Built on | What it brings to the workflow | Why this one |
|---|---|---|
| **[Claude Code](https://code.claude.com)** | Where everything runs: skills carry each step, hooks enforce the rules | A hook runs every time; a request in a prompt can be forgotten: one study found agents followed about half of the rules given only in the prompt ([paper](https://arxiv.org/abs/2612.12229)). Enforcement is what keeps the agent from drifting, and Claude Code's hooks make it possible |
| **[The Architect](https://github.com/soyenriquerocha/the-architect)** (Enrique Rocha) | The design interview | It asks the right questions and checks versions live, so the agent starts from facts instead of guesses. We keep its design and drop its build plan, which is ordered by layers |
| **[Spec Kit](https://github.com/github/spec-kit)** (GitHub) | The installer that puts our skills and hooks into a project | It is widely used and already does this job well, so we build on it instead of rebuilding it. We pin one tested version |
| **Plain Node and git** (`ppc`) | The checks, the sizes, whose turn it is | Rules must answer the same way every time, so they are ordinary code, not the agent's judgment; git is the record of what really happened |

## Status

Pre-alpha. Everything described above exists and has tests, and one real project was built with it. It has not been
used by a team or by anyone other than its author. [Roadmap](ROADMAP.md) · [glossary and principles](docs/glossary.md) ·
[the contract](docs/contract-v0.1.md).

**PP** means Pragmatic and oPtimized: **Architect.PP** is the design side and **SDD.PP** is the build side.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; to report a security problem, see
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE).
