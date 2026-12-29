# How to use it

A walk through your first project with pp-suite: what to install, what to type, what you will be asked and what the agent
does on its own. For why it works this way, read [how it works](how-it-works.md); for every command, [commands](commands.md).

pp-suite is pre-alpha. It was tried on one real project, by its author, on Linux. Nothing here says it works on macOS or
Windows, with a team, or in the hands of someone else; the [roadmap](../ROADMAP.md) says what each part has and has not been
through.

## Look before you install

You can see what pp-suite says about a project without installing anything in one. From a clone of this repository, run it
on the fictional example (the outputs are in [how it works](how-it-works.md#a-worked-example)):

```bash
git clone https://github.com/GabrielV-Engineer/pp-suite.git
cd pp-suite/tools/ppc && npm ci && cd ../..

node tools/ppc/bin/ppc.mjs next examples/todo-app        # whose turn it is, and the exact command
node tools/ppc/bin/ppc.mjs overview examples/todo-app    # slices, capabilities, debt
node tools/ppc/bin/ppc.mjs show SL-001 examples/todo-app # one slice in plain words
```

## What you need

- [Claude Code](https://code.claude.com) (tried with 2.1.345). pp-suite does not work with other coding agents: it relies on
  Claude Code's hooks and skills.
- Node 22+, Python 3 and git.
- [Spec Kit](https://github.com/github/spec-kit) at the release in [`install/versions.json`](../install/versions.json) (v1.5.0).
  `ppc init` does not install it for you; when it is missing, its report prints the command for the pinned commit. Read the
  code before you run it.
- [The Architect](https://github.com/soyenriquerocha/the-architect), by Enrique Rocha, installed in Claude Code. It runs the
  design interview.

## Set up a project

Start from a git repository with no uncommitted changes: `--apply` refuses a dirty tree, so that everything it does shows up
as a diff you can read and undo.

```bash
node tools/ppc/bin/ppc.mjs init ~/my-project                  # report only: what is missing
node tools/ppc/bin/ppc.mjs init ~/my-project --apply --shim   # set it up; --shim puts `ppc` on your PATH
```

Read the report of the first command before you run the second. What `--apply` writes into the project, and what it
deliberately does not do, is in [install](../install/README.md).

## Your first session

Open Claude Code in the project and type **`/pp`**. That is the only command you need. It looks at what is next, does it,
and goes on until the next thing is a decision that is yours. These are the stages of a project, and what each asks of you:

| Stage | What you see | What you do |
|---|---|---|
| **No design yet** | `/pp` points you to The Architect's interview | Answer the interview. The agent researches and proposes a design: stack, components, data, quality targets, what is out of scope |
| **Hand-off** | The design is turned into a checked design, and the agent lists what it added that you never asked for | Keep or cut each extra. In the first real project, 13 extras were flagged; 9 were kept and 4 cut, in five minutes |
| **Interface** (only if there is a frontend) | One HTML mockup per screen | Approve each screen's mockup, or ask for a change |
| **Standards** | Questions about security, observability, git, CI, experience and code review at the close, each with a recommendation | Adopt the recommendation, choose another, or say "later" |
| **Slices** | The design split into thin vertical slices, each with a "does not" list | Approve the list, then approve each slice before it starts |
| **Build** | The agent builds one slice: tests and code together, in small commits | Nothing. Read the tests if you want to |
| **Close** | An audit: what changed, what was left out, what is still open. For a slice with screens, screenshots of the real app next to the mockups (they stay on your machine, not in git) | Decide the debt it recorded: pay it later, accept it, or drop it |

Then the next slice starts, and the loop repeats. A slice that finds the design wrong does not improvise: it stops and
opens a change request, which you decide (see [When the design is wrong](#when-the-design-is-wrong)).

### How a decision reaches you

Decisions come as a question in Claude Code's question panel. Each option says in one line what happens if you pick it, and
"Not yet" is always one of them. You can also answer in your own words. What you pick runs the exact command it stands for,
once, and only that command: the agent cannot approve something for you. An example, and the hook behind it, are in
[how it works](how-it-works.md#a-worked-example).

### When `/pp` stops

It stops when you picked no command, when something fails or is refused, when a slice has just closed, and when nothing is
left. Before it stops it asks the decisions that wait, and it ends with two lines. A refused command says why in its message.

## Coming back after a pause

Nothing lives in the chat. The state is in files and in git, so a session can end and the next one pick up.

- Open Claude Code and type `/pp`. The start of the session already shows the state.
- Or ask without the agent: `ppc next` says whose turn it is and the exact command; `ppc status` shows every slice and its
  phase; `ppc overview` shows progress by capability and debt by component.
- Right after a slice closes, `ppc next` suggests `/clear`, which only you can type: the slice's record is in `.sddpp/` and
  git, so a clean context loses nothing. When Claude Code compacts a long conversation, a hook asks the summary to keep the
  slice in progress and your unwritten decisions; this is tested, and **not yet seen in a real compaction**.

## When the design is wrong

A slice that finds the design wrong stops and opens a change request that states the problem and the proposal. You can open
one yourself too (`ppc change-request --design`). You accept or reject it; if you accept, the design is revised (`/pp-change`)
and the slices planned against the old revision are flagged for you to re-read. The design is firm, not frozen, and a change
leaves a record.

## Other kinds of work

- **A bug:** a `fix` slice that starts from a test reproducing it; no design phase. Its audit says how the test was seen to fail.
- **Exploring an idea:** a `spike`: time-boxed, no TDD, thrown away; only its outcome is kept.
- **An existing project:** The Architect's `/architect-brownfield` maps the repository first, and slices start with tests of
  the current behavior. pp-suite has not been tried on an existing project; the roadmap lists it under "Later".
- **A risky slice:** use the strict cycle for that slice (red tests you approve, then tests locked while the code is written).
  The blueprint's `default_mode` sets the cycle for the project and a slice can set its own; the first real project used the
  light cycle for every slice. See [two cycles](how-it-works.md#two-cycles-light-and-strict).

## What it costs

In the first real project, one developer, 34 slices:

- About 3.80 USD per slice at API prices (about 129 USD in total), and about 15 hours of agent sessions over 8 working days.
- About 70% of the commits were records (plans, audits, debt, change requests), not code. That is the price of the method,
  and it is real. The agent wrote all of it. Since 2026-12-28 the records of a slice go in one commit, and with a branch per slice the
  main branch reads one line per slice ([git](standards.md#git-branches-merges-and-squashes)). That project has not been repeated, so there is no new figure.
- You make roughly 50 decisions over the project, each one a click in the panel.
- On slice-sized tasks, the strict cycle matched a plain prompt in quality and cost 2.5 times more. That is why the light cycle
  is the one the first project chose.

The numbers and what they do not show are in [the report](first-real-project-report.md) and in the
[README](../README.md#how-it-was-tested-honestly).

## Limits to know about

- **The guard is a guard rail, not a security boundary.** It stops an agent that cooperates from editing approved tests or
  approving for you. An agent that can edit `.claude/settings.json` could undo it.
- **There is no evidence that pp-suite writes better code** than a good prompt. What it gives you is control and a record.
- **Process checks are not product checks.** In the first project they passed while the real app did not start. A slice with
  screens now needs the real app opened and captured before it can close; for anything else, use what you build.
- **Not tried:** a second project, a team, another person using it, macOS, Windows, and `/pp` going on by itself in an
  interactive session end to end.

## Check it yourself

```bash
node tools/ppc/bin/ppc.mjs validate <project> --strict   # the contract: design, slices, debt, standards
node tools/ppc/bin/ppc.mjs check-git <project>           # audits against the real commits
```

These are the same checks CI runs. If a slice's audit says something the git history does not support, `check-git` says so.
