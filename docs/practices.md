# Practices: change how the work is done

pp-suite brings a default way of doing each kind of work: how tests are written, how slices are cut, what a review looks for. If you work
another way, replace it. pp-suite then follows yours, in every phase, and does not get in the way.

## Change one from the chat

Say what you want, in your own words:

> I want the tests in Given/When/Then, integration tests first.

Claude shows the practice in force and how yours would read, and asks where it applies:

| Answer | What happens |
|---|---|
| **Just this time** | It is followed in this conversation. Nothing is written |
| **For this project** | It is written to `.sddpp/practices/tests.md`, in git, so it applies to everyone who works here |
| **For me, in every project** | It is written to `~/.config/pp-suite/practices/tests.md`, on your machine only |

`/pp-practices tests` does the same, and so does writing the file by hand. In `/pp-settings` they are the **Instructions** of each area: you write them there
and save them with the rest. To go back, delete the file, or leave the text empty in the panel.

## Which one is followed

The first file that exists, whole: **the project's, then yours, then pp-suite's default**. `ppc` picks it, not the model. Nothing is merged,
because two instructions that disagree would be followed at random. An empty file does not count.

| Area | What it decides | Read by |
|---|---|---|
| `planning` | How slices are cut, ordered and described | `/pp-plan` |
| `code` | How production code is written | `/pp-build`, `/pp-green`, `/pp-refactor` |
| `tests` | Which tests, in what style and order | `/pp-build`, `/pp-red`, `/pp-refactor` |
| `data` | How the database is designed, changed and read | `/pp-build`, `/pp-green` and `/pp-audit`, when the slice touches a `database` component |
| `security` | How security is built and checked | `/pp-build`, `/pp-green` and `/pp-audit`, when the slice touches a `backend` or `database` component |
| `observability` | How logs, metrics and errors are done | The same, for `backend` or `infra` components |
| `frontend` | How screens are designed and built | `/pp-design ui`; also `/pp-build` and `/pp-green` when the slice touches a `frontend` component |
| `review` | What a review looks for | `/pp-check`, `/pp-audit` |
| `operations` | How a version is deployed, what is looked at after and what is urgent | `/pp-release` |
| `incidents` | Which errors in service matter and how soon | `/pp-incidents` |

- `ppc practices` lists the areas, which one is in force, and any file whose name is not an area.
- `ppc practices <area> --default` prints pp-suite's own, to start from it.
- A slice's card names the practices someone wrote. A project that wrote none sees nothing new.
- `data`, `security` and `observability` have no default strategy: without a practice, the [standard](standards.md) you adopted and the
  [maturity](maturity.md) checklist apply.

## What a practice does not change

| What | Where it changes |
|---|---|
| Whether tests are required, the line budget, which files are tests (`test_policy`, `budgets`, `test_paths`) | The design; once a slice has started, through a change request you accept |
| Light or strict cycle | When a slice starts. Strict means tests first; for another order, use light |
| Approvals, approved tests staying locked, the test that reproduces a bug before its fix, the state only `ppc` writes | Nothing: these protect you |

If a practice asks for one of these, Claude keeps the rule, follows the rest, and says so.

## Tests with other names

`ppc` knows a test by its path: `tests/`, `*.test.*`, `*.spec.*`, `test_*` and a few more. A file such as `e2e/login.cy.ts` or
`features/login.feature` counts as production code: it spends the budget, and it is not locked. Declare the paths in the blueprint:

```yaml
test_paths:
  - e2e/**
  - "**/*.feature"
```

They are added to the fixed names. `*` stays inside a folder and `**` crosses folders. Keep them narrow: a glob that also matches
production code would take that code out of the budget, which is why the design holds them.

## Limits

- **A practice is text.** It is as strong as the agent's obedience; no check reads whether it was followed. The audit says in one line per area
  whether it was.
- A practice in a project you cloned is an instruction someone else wrote, like its `CLAUDE.md`. Read it as you would read that.
- A personal practice is never copied into the project or an audit; the skills say so, and the card prints only the area.
- **A personal skill named like one of pp-suite's replaces it.** Claude Code runs `~/.claude/skills/pp-build` instead of the project's, without a
  message. `ppc init` and the start of a session say so. Use a practice instead.
