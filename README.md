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

Design your idea in a guided interview, then type `/pp`. The agent plans, builds and reviews in small steps, and asks you when a
decision is yours.

- **The design stays yours.** It does not change without your decision.
- **You always know where you are.** One command says what comes next and whose turn it is.
- **Nothing gets lost.** Decisions, shortcuts and their reasons are kept in your repository.

> Only for Claude Code. Pre-alpha: one real project built so far, by its author.

[Quick start](#quick-start) · [How to use it](docs/how-to-use.md) · [How it works](docs/how-it-works.md) · [Commands](docs/commands.md)

## See it work

**The shop's log was about to give away its customers' orders.** It printed the full address of each order, and anyone with that
address could open it and see the buyer's email. The owner noticed while reading the tests, before any code was written, and said so.
The agent did not just patch it; it asked:

<p align="center">
  <img src="docs/images/ask-panel.png" width="720" alt="Claude Code explains that the request changes the design and asks whether to print only the first 6 characters of an order's code. The options are: yes, accept it; no, reject it; not yet.">
</p>

You accept, and the rule becomes part of the design:

```diff
-revision: 5
+revision: 6
+- In both of those lines, the code in a `/pay/` or `/orders/` address is cut to its first 6 characters
+  (`GET /orders/3fa9c1 200`): the whole code is what protects the order.
```

**Then the review caught what everyone had missed.** While closing that slice (a small piece that works from end to end), it found
that a mistyped address still printed the whole code. The agent wrote it down, asked, and the next slice fixed it.

**Back after two weeks?** `ppc next` says what comes next and whose turn it is, from your files and git, not from the chat:

<p align="center">
  <img src="docs/images/how-next.png" width="760" alt="The output of ppc next in a terminal: the next step, whose turn it is, the exact command and which slices are blocked.">
</p>

*Real screenshots of a fictional project; the owner's part was played for the demo.*

## The problems it tackles

If you build with AI, you have probably met some of these. None of them is about writing code; they are about keeping control of it.

| What happens to you | What experts say | What pp-suite does |
|---|---|---|
| **You explain how to work in every prompt**, and the agent still skips it | A hook applies "every time, no matter what the model decided to do" ([Claude Code docs](https://code.claude.com/docs/en/best-practices)) | Your way of working lives in the project, and hooks and code hold the key rules |
| **Every session starts from zero** and breaks what another one fixed | The key was "finding a way for agents to quickly understand the state of work when starting with a fresh context window" ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | The state lives in files and git, and every bug fix starts from a test |
| **You ask for one thing and get ten** | One feature at a time was "critical to addressing the agent's tendency to do too much at once" ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | One slice at a time, with a list of what it does not do |
| **It looks ready, and then the bugs and the debt show up** | An agent would "see that progress had been made, and declare the job done" ([Anthropic](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents)) | Every slice closes with an audit, and what is pending waits for your decision |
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

If Spec Kit is missing, the report gives you the command to install it. Commit your changes before `--apply`, so you can review
everything it adds.

**3. Start.** Open Claude Code in your project and type **`/pp`**. With no design yet, it points you to the interview.

Your first session, step by step, is in [how to use it](docs/how-to-use.md); versions and details are in
[install](install/README.md).

## How it works

```mermaid
flowchart LR
    A[Your idea] --> B[Design<br/>interview]
    B --> C{You approve}
    C --> D[Build<br/>one slice]
    D --> E[Audit]
    E --> F{You decide<br/>the debt}
    F -->|next slice| C
    D -.->|the design is wrong| G{You decide<br/>the change}
    G -.-> D
```

A **vertical slice** crosses everything it needs, from the interface to the database, and works from end to end. It also lists what
it does *not* do. The plan *is* the slices, so it does not go stale in a separate document.

**The design is firm, not frozen.** It sets what each part owns and what it may depend on: a frontend that depends
directly on the database is an error in the design. If a slice finds the design wrong, the agent stops, you decide, and the change is on record.

- **No model decides what comes next.** `ppc` does, in plain code, from your files and git.
- **Hooks** stop the agent from editing the design during a slice, or from approving something for you.

This is a guard rail, not a security boundary, and a few rules still depend on the agent's judgment.
[What enforces each rule](docs/enforcement.md) says which.

| Step | You | The agent |
|---|---|---|
| **Design** | Answer the interview, and keep or cut what it added | Researches and proposes the full design |
| **Plan** | Approve each slice before it starts | Splits the design into thin slices |
| **Build** | Nothing, unless the design turns out to be wrong | Writes code and tests in small commits |
| **Close** | Decide the debt | Reviews the work and records what is still open |

## What you keep in sight

**`/pp` runs the whole flow.** It does the next step, brings you each decision and goes on. The commands below are for when you want
to look for yourself:

| You keep control of | What it means | Where you see it |
|---|---|---|
| **Interface** | You approve one mockup per screen before it is built | `/pp-design ui` |
| **Security and observability** | You choose the level, and each slice it applies to answers for it at its close | `ppc standards` |
| **Progress** | What comes next, and whose turn it is | `ppc next` |
| **Each slice** | What it does, what it does not do and which files it changed | `ppc show SL-002` |
| **Bugs and technical debt** | You decide which debt to pay, accept or drop, and every bug fix starts from a test that reproduces it | `ppc overview` |
| **Code maturity** | Which files are still a prototype and which are ready for production | `ppc maturity` |
| **Release** | What is left to settle before production, and what pp-suite cannot check | `ppc release-check` |

So, can the ticket shop go live? Its features are finished, but not everything is settled:

<p align="center">
  <img src="docs/images/how-release-check.png" width="760" alt="The output of ppc release-check in a terminal: features, bugs, technical debt, tests and contract pass; code maturity is still to settle.">
</p>

## Make it yours

**Say it once, not in every prompt.** pp-suite works with its defaults from day one, and you change what does not fit you:

- **Your way of working.** Say "I want integration tests first" and choose whether it applies this time, to this project or to all
  of yours ([practices](docs/practices.md)).
- **Your tools.** Choose once which skill, plugin or MCP server does each job, and the agent is told when to use it
  ([tools](docs/tools.md)).
- **Your level of rigor.** Tests and code together for most work, or strict TDD, with the tests you approved locked, for the risky
  parts.
- **Your pace.** Go one slice per session, starting each chat clean, or build two at once, each in its own chat and git worktree.
  You choose how much pp-suite does: **manual** (the default: you make the folders and join the work), **assisted** (it makes the
  folders and joins what is closed; you open the chats) or **automatic** (it also launches the chats, with a spending limit you
  set). You approve every slice in all three ([how to do it](docs/how-to-use.md#step-13-build-several-slices-at-once)).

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

From their READMEs, December 2026. They have not been measured against each other, except for
[one test with Spec Kit](docs/e2e-test-report.md).

## Try it and tell me

pp-suite is pre-alpha, and so far only I have used it. If you try it,
[open an issue](https://github.com/GabrielV-Engineer/pp-suite/issues) and tell me where it got in your way. That is what helps most
right now.

## Learn more

[Roadmap](ROADMAP.md) · [Glossary](docs/glossary.md) · [Where the ideas come from](docs/ideas.md) ·
[Third-party code](THIRD_PARTY.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

pp-suite is built on [Claude Code](https://code.claude.com), [The Architect](https://github.com/soyenriquerocha/the-architect) by
Enrique Rocha, and [Spec Kit](https://github.com/github/spec-kit) by GitHub.

[MIT](LICENSE) license.
