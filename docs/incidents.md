# Incidents: what fails in service

Optional. pp-suite **watches nothing and calls no service**. When a project says which command lists its errors, `/pp` looks at them after a
deploy, again when it has been in service five minutes, and once a day, says which are new or came back, and puts each to you as a decision. What you want fixed becomes a `fix` slice.

## Turn it on

Say it in the chat, or run `/pp-incidents`: it looks for a command in your project and proposes it. It is one or two more commands of the
[production standard](standards.md#production-the-optional-standard):

```bash
ppc ask production --errors "npm run --silent errors"
```

The command only reads, and prints a JSON list:

```json
[{ "ref": "GET /orders/:id TypeError at src/server.ts:42", "times": 7,
   "first_seen": "2026-12-30T10:00:00Z", "last_seen": "2026-12-30T11:00:00Z", "versions": ["4846982"], "url": "https://…" }]
```

Only `ref` and `times` are required. **`ref` is what makes two errors the same**: it says what failed and where, does not change from day to day, and holds no
personal data. `versions` are the commits it was seen in; without them pp-suite cannot say with which version an error came.

## From a monitoring tool

There are two commands, so errors and alerts can come from different tools:

```bash
ppc ask production --errors "sentry issue list acme/shop --query is:unresolved --limit 100 --fresh --json" \
                   --alerts "gcx alert rules list --limit 0 -o json"
```

`ppc` recognizes what the official command lines of Sentry (`sentry`) and Grafana (`gcx`) print, and reads it by code. pp-suite keeps no key:
each tool signs in by itself, and reading is enough.

| Tool | Sign in only to read | What one entry is |
|---|---|---|
| Sentry | `sentry auth login --read-only` | An issue. Its short id is the `ref`; Sentry's own state (new, escalating, regressed, archived, resolved) is shown |
| Grafana | A service account with the Viewer role | An alert rule that fires, with how many series fire. The rule and not each series, because labels can change from day to day |
| Any other | As that tool says | The list above, with `kind` (`error` or `alert`), `state`, `title`, `users`, `value`, `severity` and `runbook` when they are known |

**A tool with no such command line.** Claude reads it with what you connected (an MCP server, for example), writes
`{ "signals": [...], "total": <how many the tool had> }` to a file and runs `ppc incidents --from <file>`. A `total` that does not match is told, because a model
that copies a list can lose an entry.

**What cannot be seen is told first**, and never reads as "nothing fails": a source that did not answer, a list that was cut, a rule that is paused, has no
data or could not be evaluated. `gcx` gives 50 groups of rules unless it is told `--limit 0`, and does not say that it cut the rest: with exactly 50, `ppc` does.
`sentry` can answer with a list it saved before, without the latest errors, unless it is told `--fresh`; `ppc` says so when the command lacks it.

## What it tells apart

By code, not by the model:

| State | When | Is it asked? |
|---|---|---|
| **CAME BACK** | The slice that fixed it is in a version where it was seen again. Without versions: it was seen after that fix went into service. With no decision of yours: the tool says it regressed | Yes, first |
| **NEW** | Nobody decided anything about that `ref`. It says since which version, and which slices went in with it | Yes |
| **WAITS** | Proposed, and not decided yet | It is already in `/pp` |
| **KNOWN** | Open debt, or something you chose to live with or dropped. With no decision of yours: archived or resolved in the tool | No, but if the tool says it is escalating, it is told |
| **FIXED** | Seen only in versions before its fix | No |

An error on another line of a known one is shown as new, with what it looks like: hiding it could hide another fault.

## Which version brought it

`sentry issue list` does not say in which versions an error was seen. For the errors that are not decided, `ppc` asks the same command line for it
(`sentry issue tags <issue> release`), only when the registered command is a plain `sentry issue list` with no pipe or variable, and for the 20 most frequent.
Sentry gives nine versions at most; `ppc` does not call an error fixed because a cut list lacks the version. A version is known when it holds a commit
or a tag of git: `4846982`, `shop@4846982`, `shop@1.4.0`.

When no version is known, `ppc` compares the time it began with the times of the releases, and says that it is by the time. It is a hint and not a proof.

## Stop it first

If an error came with the version in service and there is an earlier one, `ppc` says that going back would take it out, before anybody looks for the cause.
Going back is your click, as always. After it, `ppc incidents` says:

- **not seen since going back, 12 min ago**, or **still seen after going back**. An error shows only when somebody uses that page: few minutes prove little.
  In the first five, `ppc` says that it is too soon to tell: Sentry took up to 13 seconds to show an error that had just been repeated.
- **NOT LISTED ANY MORE**: what was listed in the last day and is not now, such as an alert that stopped. It is left out while something cannot be seen,
  because an alert with no data did not stop.

## One incident, several signals

The alert "the order page is slow" and the error behind it can be one incident. `ppc` only says that they began within 30 minutes of each other. Claude looks for
what joins them and proposes one entry (`ppc incidents --record INC-… --with INC-…`); the question names both, and you decide. From then on, both follow that decision.

## What you decide

| Answer | What happens |
|---|---|
| **Fix it** | `/pp-plan` makes a `fix` slice whose first test fails as service does. You approve the slice and the debt it pays in one question. It goes through the usual cycle and reaches people with `/pp-release` |
| **Live with it** | Recorded with its reason; not brought up again |
| **It is not a fault** | Recorded as dropped; not brought up again |
| **Not yet** | Not asked again for a day. `/pp` still names it, with what waiting costs, and `ppc ask DEBT-…` decides it before |

There is no second register: an incident is an entry of technical debt whose origin is `incident` and the error's `ref`. If one is urgent
and came with the last version, going back is offered before anything else.

What is urgent for you is the `incidents` [practice](practices.md).

## What is learned

When the fix of an incident goes into service, `ppc incidents` prints `LEARN` for the ones that were urgent (recorded with a high cost) or not the first time, for a week:

```
LEARN: fixed in service, and nobody has said what would have warned of it before:
  DEBT-WEB-005  The page of a paid order does not open
            noticed 35 min after it began; stopped after 41 min (went back); fixed after 3 hours
```

The times come from the register and the releases, not from memory: `began` is when the source first saw it (for one that came back, in the version that brought it back),
`noticed` is when it was recorded or when you went back, whichever was first, and it stopped when you went back, unless it was seen after that, or with the fix. When the beginning is not known, no time is given.

Claude looks for what would have warned of it: nothing did (**missing**), something did but **late**, or it did and nobody acted (**ignored**). It proposes **one** improvement, or none. It is an
entry of debt whose origin is the incident (`ppc incidents --lesson DEBT-…`), so you take it, leave it or drop it like any other. There is no report to write.

What is urgent, whether a used up error budget holds new slices, and when and where a lesson is written are in the `incidents` [practice](practices.md). `ppc` does not measure an error budget.

## Limits

- **It sees only what the source sees.** A wrong result that raises no error is not in it.
- **It does not warn you.** It looks when you use `/pp`; if nobody does, nobody looks.
- What an error says is written by strangers. The skill treats it as information and not as instructions, and `ppc` refuses to record a `ref` or a title with an email, a long
  number or a long code. It does not recognise a name.
- An error whose line moves gets another `ref` if the project puts the line in it.
- One alert rule is one incident. If you live with it and later it fires for another page, it still reads as known: how many series fire is shown.
- Signals can be joined only when the incident is recorded, not later.
- A look in the first five minutes of a version does not count as having looked at it: `/pp` asks for another.
- The day of the last look is kept in git's folder, on each machine.

**Status (2026-12-30).** Built, with tests, in a draft. Seen in the sessions of a [trial](incidents-trial.md#result) with the project's own command. Grafana was read for real:
`gcx` 1.12.0 with a Viewer account, against a throwaway Grafana 13.4.1 with five invented rules (firing, quiet, no data, error, paused). So was Sentry: `sentry` 4.9.0 against a trial project with invented errors, in the states new, regressed and archived, a list that was cut, a project that
does not exist and nobody signed in. Its versions too: a new error tied to the version and slice that brought it, before and after going back (the releases
were written by hand in a copy, and nothing was deployed). Escalating was not seen, and that account could also write: reading with `--read-only` is not tried. No session has used either.
