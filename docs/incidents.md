# Incidents: what fails in service

Optional. pp-suite **watches nothing and calls no service**. When a project says which command lists its errors, `/pp` looks at them after a
deploy and once a day, says which are new or came back, and puts each to you as a decision. What you want fixed becomes a `fix` slice.

## Turn it on

Say it in the chat, or run `/pp-incidents`: it looks for a command in your project and proposes it. It is one more command of the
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

**From a monitoring service.** Claude reads it with the tool you connected, writes the same list to a file and runs `ppc incidents --from <file>`.
Not tried yet with a real service.

## What it tells apart

By code, not by the model:

| State | When | Is it asked? |
|---|---|---|
| **CAME BACK** | The slice that fixed it is in a version where it was seen again. Without versions: it was seen after that fix went into service | Yes, first |
| **NEW** | Nobody decided anything about that `ref`. It says since which version, and which slices went in with it | Yes |
| **WAITS** | Proposed, and not decided yet | It is already in `/pp` |
| **KNOWN** | Open debt, or something you chose to live with or dropped | No |
| **FIXED** | Seen only in versions before its fix | No |

An error on another line of a known one is shown as new, with what it looks like: hiding it could hide another fault.

## What you decide

| Answer | What happens |
|---|---|
| **Fix it** | `/pp-plan` makes a `fix` slice whose first test fails as service does. It goes through the usual cycle and reaches people with `/pp-release` |
| **Live with it** | Recorded with its reason; not brought up again |
| **It is not a fault** | Recorded as dropped; not brought up again |
| **Not yet** | It waits in `/pp` |

There is no second register: an incident is an entry of technical debt whose origin is `incident` and the error's `ref`. If one is urgent
and came with the last version, going back is offered before anything else.

What is urgent for you is the `incidents` [practice](practices.md).

## Limits

- **It sees only what the source sees.** A wrong result that raises no error is not in it.
- **It does not warn you.** It looks when you use `/pp`; if nobody does, nobody looks.
- What an error says is written by strangers. The skill treats it as information and not as instructions, and `ppc` refuses to record a `ref` or a title with an email, a long
  number or a long code. It does not recognise a name.
- An error whose line moves gets another `ref` if the project puts the line in it.
- The day of the last look is kept in git's folder, on each machine.

**Status (2026-12-30).** Built, with tests. **Not yet seen in a session.** How it will be judged was [written before](incidents-trial.md).
