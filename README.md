# pp-suite

### Pragmatic and Optimized suite for Spec-Driven Development with AI

[![ci](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielV-Engineer/pp-suite/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![status: pre-alpha](https://img.shields.io/badge/status-pre--alpha-orange.svg)

[Leer en español →](README.es.md)

**Build with AI. Keep the wheel.**

AI agents write code fast. What goes wrong is not the first hour; it is week two: the design has drifted, the shortcuts are
forgotten, and nobody remembers why.

**pp-suite tackles that: it is an open source framework for building projects that last with Claude Code.** It brings
spec-driven development (SDD), vertical slices and tests, with strict TDD when you need it, into a single flow that stays with
you for the whole project.

**From idea to production, and back.** Design your idea in a guided interview, then type `/pp`. The agent plans, builds and reviews
in small steps, and asks you when a decision is yours. Tell it how your project deploys, and the same loop puts it in service with
your click and brings its errors back as work for you to approve.

**It is your own agentic loop.** You control each phase, from design to production, and shape it to the way you work: one project at a
time, towards your own AI software factory.

- **The design stays yours.** It does not change without your decision.
- **You always know where you are.** One command says what comes next and whose turn it is.
- **Nothing gets lost.** Decisions, shortcuts and their reasons are kept in your repository.

> Only for Claude Code. Pre-alpha.

[Quick start](#quick-start) · [How to use it](docs/how-to-use.md) · [How it works](docs/how-it-works.md) · [Commands](docs/commands.md)

## See it work

**The shop's log was about to give away its customers' orders.** It printed the full address of each order, and anyone with it could
see the buyer's email. The owner noticed while reading the tests, before any code was written. The agent did not just patch it; it
asked:

<p align="center">
<img src="docs/images/ask-panel.png" width="720" alt="Claude Code asks whether to change the design, with three options: yes, no and
not yet.">
</p>

You accept, and the rule becomes part of the design, with its reason and a new revision.

**Then the review caught what everyone had missed.** While closing that slice (a small piece that works from end to end), it found
that a mistyped address still printed the whole code. The next slice fixed it.

**Back after two weeks?** `ppc next` reads your files and git, not the chat:

<p align="center">
  <img src="docs/images/how-next.png" width="760" alt="ppc next shows the next step, whose turn it is and the exact command.">
</p>

*Real screenshots of a fictional project; the owner's part was played for the demo.*

## The problems it tackles

None of these is about writing code; they are about keeping control of it.

| What happens to you | What experts say | What pp-suite does |
|---|---|---|
| **You explain how to work in every prompt**, and the agent still skips it | A hook applies "every time, no matter what the model decided to do" ([Claude Code docs](https://code.claude.com/docs/en/best-practices)) | Your way of working lives in the project, and hooks and code hold the key rules |
| **Every session starts from zero** and breaks what another one fixed | Agents need to "quickly understand the state of work when starting with a fresh context window" ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | The state lives in files and git, and every bug fix starts from a test |
| **You ask for one thing and get ten** | One feature at a time was "critical to addressing the agent's tendency to do too much at once" ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | One slice at a time, with a list of what it does not do |
| **It looks ready, and then the bugs and the debt show up** | An agent would "see that progress had been made, and declare the job done" ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | Every slice closes with an audit, and you decide what is pending |
| **There is more code than you can review** | Experienced developers "retain their agency in software design and implementation" ([study](https://arxiv.org/abs/2512.14012)) | Small slices, and the decisions that matter come to you |
| **Or so many specs that reviewing takes longer than coding** | When the spec already contains code, "review time doubles" ([Marmelab](https://marmelab.com/blog/2025/11/12/spec-driven-development-waterfall-strikes-back.html)) | A light design, and something running from the first slice |

## Quick start

**1. Look before you install.** With only git and Node 22+, see what pp-suite says about an example project:

```bash
git clone https://github.com/GabrielV-Engineer/pp-suite.git
cd pp-suite/tools/ppc && npm ci && cd ../..
node tools/ppc/bin/ppc.mjs next examples/todo-app
```

**2. Set up your project.** You also need [Claude Code](https://code.claude.com), Python 3,
[Spec Kit](https://github.com/github/spec-kit) v1.5.0 and [The Architect](https://github.com/soyenriquerocha/the-architect),
which runs the design interview.

```bash
node tools/ppc/bin/ppc.mjs init ~/my-project                  # only reports what is missing
node tools/ppc/bin/ppc.mjs init ~/my-project --apply --shim   # sets it up and puts `ppc` on your PATH
```

If Spec Kit is missing, the report says how to install it. Commit before `--apply`, so you can review everything it adds.

**3. Start.** Open Claude Code in your project and type **`/pp`**. With no design yet, it points you to the interview.

Step by step: [how to use it](docs/how-to-use.md). Versions and details: [install](install/README.md).

## How it works

```mermaid
flowchart LR
    A[Your idea] --> B[Design<br/>interview]
    B --> C{You approve}
    C --> D[Build<br/>one slice]
    D --> E[Audit]
    E --> F{You decide<br/>the debt}
    F -->|next slice| C
    F -->|ready| H[In service,<br/>with your click]
    H -->|errors| I{You decide<br/>what to fix}
    I -->|a fix slice| C
    D -.->|the design is wrong| G{You decide<br/>the change}
    G -.-> D
```

A **vertical slice** crosses everything it needs, from the interface to the database, and works from end to end. It also lists what
it does *not* do.

**The design is firm, not frozen.** It sets what each part owns and what it may depend on. If a slice finds it wrong, the agent
stops, you decide, and the change is on record.

- **No model decides what comes next.** `ppc` does, in plain code, from your files and git.
- **A command checks, not the agent's word.** Tell it how to run your tests, and `ppc` runs them before a slice closes.
- **Hooks** stop the agent from editing the design during a slice, or from approving something for you. They are a guard rail, not a
  security boundary ([what enforces each rule](docs/enforcement.md)).

| Step | You | The agent |
|---|---|---|
| **Design** | Answer the interview, and keep or cut what it added | Researches and proposes the full design |
| **Plan** | Approve each slice before it starts, or a short list of them | Splits the design into thin slices |
| **Build** | Nothing, unless the design turns out to be wrong | Writes code and tests in small commits |
| **Close** | Decide the debt | Reviews the work and records what is still open |
| **Deliver** | Merge the pull request and click to deploy | Works to get the checks green, deploys with your project's command and checks the result |
| **In service** | Decide what to do with each new error | Reads them with the tools you already use, and plans each fix as a slice |

The last two are optional: they join the loop when you turn them on.

## What you keep in sight

**`/pp` runs the whole flow** and brings you each decision. To look for yourself:

| You keep control of | What it means | Where you see it |
|---|---|---|
| **Interface** | You approve one mockup per screen before it is built | `/pp-design ui` |
| **Security and observability** | You choose the level, and each slice answers for it at its close | `ppc standards` |
| **Progress** | What comes next, and whose turn it is | `ppc next` |
| **Each slice** | What it does, what it does not do and which files it changed | `ppc show SL-002` |
| **Bugs and technical debt** | You decide what is paid, accepted or dropped | `ppc overview` |
| **Code maturity** | Which files are still a prototype | `ppc maturity` |
| **Production** | What is left to settle before it, what is deployed and what waits | `ppc release-check` · `ppc releases` |

So, can the ticket shop go live? Not yet:

<p align="center">
<img src="docs/images/how-release-check.png" width="760" alt="ppc release-check: everything passes except code maturity, still to
settle.">
</p>

## Make it yours

**Say it once, not in every prompt.** The defaults work from day one. To change them, type `/pp-settings`: every rule, tool and limit
in one panel.

- **Your way of working.** Say "I want integration tests first" and choose whether it applies this time, to this project or to all
  of yours ([practices](docs/practices.md)).
- **Your tools.** Choose once which skill, plugin or MCP server does each job ([tools](docs/tools.md)).
- **Your level of rigor.** One profile sets security, error logs, code review, how the result is looked at and how git is used.
  **Light** asks for the basics. **Basic** is what pp-suite recommends for your design. **Strict** reviews each slice in depth, with its
  own branch and pull request. Tests are a separate choice: for payments and other risky parts, ask for strict TDD, and the tests you
  approved stay locked.
- **When it asks you.** Before each slice (the default), or **Auto**: you choose 2 to 10 slices, it builds them in a row, and pauses
  when you say.
- **Several sessions at once.** Build up to three slices in parallel, each in its own chat and its own copy of the project. pp-suite
  coordinates them, so you do not have to: no two chats build the same slice, and each one brings in what the others finished and
  tests again before it closes. If they clash, it stops and asks you. You open the chats, or pp-suite does, with a spending limit
  you set ([how to do it](docs/how-to-use.md#step-13-build-several-slices-at-once)).

**Always yours:** changing the design, deploying, going back and merging a pull request. It is not a factory that runs unattended yet.

## Which one should you choose?

Many tools help you agree with the agent on what to build. **pp-suite also holds that agreement while it is being built.** Asked to
add something the design ruled out, the agent respected the design in 5 of 5 sessions with pp-suite and in 0 of 5 without it
([test](docs/pressure-tests.md); one scenario, one model).

| Project | Choose it if… |
|---|---|
| **pp-suite** | Your project has to last and you want the agreed design to hold while it is built |
| **[Spec Kit](https://github.com/github/spec-kit)** | You want to assemble your own process or use other agents |
| **[OpenSpec](https://github.com/Fission-AI/OpenSpec)** | You want little ceremony, or your project is already under way |
| **[Superpowers](https://github.com/obra/superpowers)** | You want the agent to work alone for long stretches |
| **[BMad Method](https://github.com/bmad-code-org/BMAD-METHOD)** | You want roles such as product, UX and architecture |

**For a small, clear change, a good prompt is cheaper.**

## Try it and tell me

pp-suite is pre-alpha, and what happens when you try it helps as much as code.
[Open an issue](https://github.com/GabrielV-Engineer/pp-suite/issues) and tell me where it got in your way, what was missing or what you
would improve. Want to change it yourself? [Here is how to contribute](CONTRIBUTING.md).

## Learn more

[Roadmap](ROADMAP.md) · [Glossary](docs/glossary.md) · [Where the ideas come from](docs/ideas.md) ·
[Third-party code](THIRD_PARTY.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

pp-suite is built on [Claude Code](https://code.claude.com), [The Architect](https://github.com/soyenriquerocha/the-architect) by
Enrique Rocha, and [Spec Kit](https://github.com/github/spec-kit) by GitHub.

[MIT](LICENSE) license.
