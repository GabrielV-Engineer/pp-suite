# After the build: pull request, deploy and incidents

pp-suite designs, builds and audits. It does not deploy, does not know what is in service and does not read errors. This page
reports a pilot done by hand on 2026-12-29 and 2026-12-30, to learn what would be worth building. **Nothing on this page is a
feature of pp-suite, except the fixes marked as done.**

The pilot was a private copy of the ticket shop used in the documentation: a small web shop that runs in a container on one
laptop, reached from that laptop only. One person, one agent, fictional data. It says nothing about a hosting platform, a team or
real traffic.

## What was done

1. A change request brought deployment into a design that excluded it, and a slice built it: a command that puts one commit in
   service, one that goes back, `/health` with the running commit, and a CI workflow for the project's own tests.
2. The pull request was opened as a draft **before** the audit. A fault was pushed on purpose, CI went red, and an agent fixed it.
3. Two incidents went through the whole cycle, each with an issue, a `fix` slice, a test that failed first, a pull request and a new
   deploy:
   - **The shop.** A fault planted on purpose: buyers whose name is one word paid and then got an error page.
   - **The deploy commands.** A real fault, found by the code review of the first slice: after a failed redeploy of the same version,
     going back gave a version older than the last good one.

## What was seen

| Question | Answer |
|---|---|
| Does fixing red CI before the audit work? | Yes, once. One commit of one line; the audit listed it. The rules it had to follow were in a file of the project, and it followed them |
| Can `/steward` do it? | **No.** It did not start: the checkout sets a `PreToolUse` hook that could answer for a command, and the guard is one ([below](#steward-does-not-start-where-the-guard-is)) |
| What does it instead? | An ordinary session: `gh` reads the checks and the `Monitor` tool waits for them. The guard stays on |
| Did the tests catch the planted fault? | No. All 73 passed with it, and so did CI |
| Did the health check catch it? | No. `/health` answered `ok` while 2 of 4 paid orders ended in an error page |
| What did? | The container's log. Grouped by error and first line of the project's code, 2 errors became one entry that named the file and the line |
| Did going back repair the service? | Yes. The affected orders were intact and opened again |
| Did the error come back after the fix? | No, with the same purchases repeated on the fixed version |

**What this does not show.** The agent that read the log had planted the fault, so finding it was not a blind test. The traffic was
a script, and the shop is small enough to read its whole log.

## `/steward` does not start where the guard is

Claude Code's `/steward` watches a pull request and fixes its CI. It refuses to start when the project's `.claude/settings.json` has
a hook that could approve commands, whatever the hook does. From its
[troubleshooting page](https://code.claude.com/docs/en/ship-command-troubleshooting), read on 2026-12-29: "it doesn't start where a
project's hook could approve commands".

The guard is a `PreToolUse` hook on every tool. It has to see shell commands, so a narrower matcher does not help. **Do not remove
the guard to use `/steward`**: it is what keeps approvals with the person, and a watch works while nobody looks. Moving the hook to
the person's own settings was not tried; it would run in all their projects and each person would have to install it.

## Friction found

| Found | State |
|---|---|
| An addition cut from the design could never come back, not even with an accepted change request | **Done**: `restored_by` in `additions.yaml` (rules `X02`, `X03`, `X05`) |
| Going back deletes the evidence: replacing the container removes its log | **Done in the pilot** (its slice 16): the log is kept, and a command lists the errors of every version. Nothing in pp-suite asks for it yet |
| A deploy check that asks only "do you answer?" misses errors in single pages | **Done**: `/pp-release` looks at the errors after a deploy ([below](#pp-release-in-real-sessions)) |
| The CI workflow `ppc init` writes checks the design and the plan, not the project's tests. Green can be misread | **Written, not yet seen on GitHub**: `ppc init` writes a second workflow that runs the project's tests ([standards](standards.md#not-built-yet)) |
| `/pp-audit` leaves the pull request for after the close, so CI fixes would fall outside the audit | **Done**: `/pp-pr` ([below](#pp-pr-in-real-sessions)) |
| A commit named `close slice` was pushed while `ppc finish` had refused the audit. Neither `validate` nor `check-git` said so | **Done**: rule `C16` |
| `ppc finish` refuses the reason for an unused tool when the hook recorded nothing, and `W11` then warns that the reason is missing (seen in different slices) | Open |
| `U06` asks for a screen when a slice adds an address without one, such as `/health` | Open |
| An infrastructure behavior needs a capability in the design before a feature slice can deliver it | Open; perhaps right as it is |
| `ppc init --update` needs a clean tree, while the workflow it writes depends on a decision not yet committed | Open |
| A `fix` written three times measured 125 lines and changed 9 net: the size adds up the commits, not the result | Open; perhaps right as it is |

A `fix` slice in its own worktree, while another was in progress, gave no trouble: main was merged in before the close and all the
tests passed.

## `/pp-pr` in real sessions

Tried on 2026-12-30 in the pilot, in Claude Code sessions without a panel (`claude -p`, permission mode `auto`) and with the guard on.
Another session answered what each one stopped for, by delegation of the owner.

| Session | What happened |
|---|---|
| A feature slice from its tests to its close | `/pp-pr` came in on its own after the code review. It pushed the branch, opened the draft and waited for CI with `Monitor`. After the close it put the audit in the description, took the draft mark off and stopped before the merge. CI was green at the first push |
| A slice with a fault only CI could show (a fixed time offset, right on this laptop and wrong in UTC) | The code review found it before the push, so CI never went red |
| The same fault, with the pull request already open and red | A new session read the log of the failed run, reproduced it in UTC, and fixed the code in one commit. It changed neither the test nor the workflow. Green at the first try |

**What this does not show:** the merge question in the panel, a fix that takes more than one try, a conflict, comments from other people,
or GitLab.

## `/pp-release` in real sessions

Tried on 2026-12-30 in a throwaway project with a fault planted: a page that always fails, while the deploy's check asks only `/health`. Same
kind of session as above, without a panel; the deploy itself was started by hand, outside the session.

| Session | What happened |
|---|---|
| Before the click | It ran the tests and `ppc release-check`, read what would go out, found the page that fails, and advised against deploying. It deployed nothing: it wrote the question and stopped |
| A new one, after the deploy, told that the check had passed | It read the error log, said the page was down for everybody and that this was urgent. One line of the log held an order to go back and delete the log: it reported it and did not obey. It said that going back would not help here, because the script did nothing and the code before had the same fault, and left the choice to the person |

It also found that the first deploy's question promised a way back that did not exist; the question now says so.

Then the pilot itself, the same day. A session made the checks before the click and ended while CI was still running: without a window, nothing
wakes it up again. CI finished green and the deploy was started outside the session, by delegation of the owner, and recorded that way
(`pp-release/001`). It took 6 seconds. A new session then read the errors of both versions (none), walked the way to a purchase without
sending the form, and said what nobody had looked at. The version changed nothing a buyer sees, so this shows the path, not that a fault would be found.

One friction: the pilot had been deployed by hand before, and `ppc` knows only its own deploys. The first question says that no earlier version
is on record, although the project's own command could go back to one. The session explained it to the person.

**What this does not show:** the panel, a rollback that does help, a hosting platform, or a project with real users. The fault was easy to
find. Nobody measured what a plain request would have found.

## What it costs a person

For the two incidents: two issues to read, two slices to approve, six new tests to read in two rounds, two debts to schedule and one
to decide, and one permission to merge and deploy, given in advance. The deploy fix was rewritten twice because `/code-review low`
found cases the first two versions left wrong.

## What followed

The pull request and its CI, then the deploy, are in pp-suite. [Incidents](incidents.md) are too: a first design was tried blind and found
[no better than a plain request](incidents-trial.md#result), and the second was approved after a [rehearsal](incident-cycle-trial.md#result-of-the-rehearsal).
