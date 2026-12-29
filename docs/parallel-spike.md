# Spike: several slices at once, each in its own git worktree

Date: 2026-12-28. Claude Code sessions run with `claude -p`, on copies of `examples/todo-app` with pp-suite installed, outside this repository.
**Only slice A below is built** (the guard, the same day). This page says what was tried, what it showed, and the smallest design it supports.

## Answer

**Two slices can be built at the same time today, each in its own worktree, with the one-slice rule as it is.** Each worktree is a checkout with its own
`.sddpp/active.json`, so `L04` holds per worktree. What fails is around it:

1. The guard reads the wrong checkout when a session *moves into* a worktree instead of starting there.
2. Bringing the branches together: `debt.yaml` conflicts, two branches invent the same ids, and a merge without a conflict can still break a test.

Whether it is worth building is a close call: in the first real project, **between 10 % and 29 %** of the slices could have gone beside another, depending on how far ahead one
may pick. The rule written before measuring was "less than 1 in 5: do not build it yet". It passes when the next five slices are planned
(22 %), and fails when only the next one to three are (10 to 18 %).

**Recommendation:** fix the guard now, because it is wrong for anyone whose session moves into a worktree. Build the other three slices below, for one person, only if you usually have five or more slices planned.

## What was tried

| # | Question | How | Result |
|---|---|---|---|
| 1 | Do two slices in two worktrees close and merge? | A script: `ppc start`, a commit and `ppc finish` in each, then `git merge --no-ff` twice | Yes. No conflict, `validate` and `check-git` 0 errors. `active.json` ends empty on both sides, so it does not conflict |
| 2 | Which files collide? | The same, where both propose debt and open a change request | Both made `DEBT-BE-002` and `CR-0002`. `debt.yaml` conflicts. The two `CR-0002` files merge **without a conflict**; only `T12` sees them. Keeping both sides of `debt.yaml` as text gave invalid YAML: 5 errors |
| 3 | Does the guard read the right checkout? | Three real sessions (Claude Haiku 5.5), one write of a test file each | **No, when the session moves.** See below |
| 4 | What if the design changes while a slice is open elsewhere? | A change request applied on `main`, then `main` merged into the open slice's branch | 0 errors, and a warning to read the change again. Works as it is |
| 5 | May two slices share a component? | Two real sessions on slices that share two components, and `git merge-tree` over the real project | Git merged the code; **a test broke**. See below |
| 6 | How many real slices could have gone together? | A read-only clone of the first real project, 78 closed slices | 10 % to 29 %. See below |
| 7 | Is what Claude Code has enough to follow the work? | `claude agents --json --all` with chats open | Yes for one person: it lists each session, VS Code chats included, with its folder and whether it is busy or idle. The slice and phase come from that folder's `active.json` |
| 8 | What does a worktree cost? | `npm ci` in the real project's interface | 2 s with a warm cache, 129 MB. Its Python environment is 1.6 GB; creating that one was not timed |
| 9 | Does it work for two people? | Two clones and a shared remote; both start SL-006 and push `slice/SL-006` | The second push is rejected. Pushing the branch, with its start commit, is enough to reserve a slice |
| 10 | Does "another chat" work? | Two real sessions at once (Claude Sonnet 5.6), one in `main` and one in a worktree | Yes. Both closed their slice, 138 s and 227 s in parallel, 0.77 USD together |
| 11 | One chat or several? | The same two slices from one session with two subagents | Several. See below |
| 12 | How to tell a slice open in another chat from one left half done? | The list of question 7 | A session whose folder is that worktree means it is open. With none, ask |

### The guard follows the session's first folder

| Session starts in | Moves to | State of each | Test file written | Right? |
|---|---|---|---|---|
| `main`, no slice | a worktree in green, tests locked | the lock is in the worktree | allowed | **No**: a locked test could be changed |
| the worktree in green | — | | blocked | Yes |
| `main`, in green | a worktree with no slice | the lock is in `main` | blocked | **No**: blocked by another slice |

`CLAUDE_PROJECT_DIR` stays as it was when a session enters a worktree, which is what Claude Code's documentation says. The sessions of
`claude agents` isolate themselves this way. The guard should judge a write by the checkout the **file** is in, not by the session's.

### A merge without a conflict that breaks a test

Two sessions built SL-004 (reject an empty title) and SL-006 (delete a task) at once. Both changed `src/server.ts` and
`public/index.html`. Git merged both files by itself; the only conflict was `debt.yaml`. `validate` and `check-git` said 0 errors, and
**1 of 8 tests failed**: SL-006 made the page call `item.append`, which the stand-in page of SL-004's test did not have. So `main`
has to come into the branch and the tests have to run again before a merge. No check that `ppc` has today would have seen it.

### How many slices could go together

Two slices count as independent when neither depends on the other and they share no component and no changed file.

| Picking among the next … planned slices | Slices with a partner |
|---|---|
| 1 | 8 of 78 (10 %) |
| 3 | 14 of 78 (18 %) |
| 5 | 17 of 78 (22 %) |
| 10 or more | 23 of 78 (29 %) |

The limit is low because a slice there touches 2.4 components on average. Two things pull the other way: the project was planned to be built in order,
and sharing a component does not always collide. Merging the real pairs with `git merge-tree`, among the next five:

| Pair | Merged without a conflict |
|---|---|
| No component in common | 20 of 30 |
| A component in common | 35 of 159 |

So components are a useful hint and not a proof. The conflicts pile up in a few files that everything touches (the page's entry point, the main
screen, the API module, one test helper).

### One chat or several

Several chats finished both slices. The single chat finished one: its two subagents were refused the shell, and it built the slices itself, one
after the other, and left the second half done, for 0.65 USD. Part of that may be how the test ran (`claude -p`, where nobody can
answer a permission prompt), so it does not say that subagents cannot do it. The reason to prefer several chats does not depend on it: **a subagent in the
background cannot open the question panel**, so it cannot ask you for an approval, and both slices had questions for the person.

One run of each; the numbers show that it works, not how often.

## How it would feel

Nothing to configure and no mode to turn on. If you never open a second chat, nothing changes.

1. You are building SL-012. `/pp` ends with one line, only when there is a candidate:
   > SL-014 can go in parallel: open another chat and type `/pp`.
2. In the new chat, `/pp` sees that SL-012 is open and asks:
   > **SL-012 is open in another chat. What do you want to do here?**
   > - Start SL-014 here, in parallel: it shares no component with SL-012 and does not wait for it
   > - Continue SL-012 in this chat
   > - Nothing for now
3. It makes the folder `.claude/worktrees/slice-SL-014` and the branch `slice/SL-014`, installs the dependencies and starts. You see no git.
4. `/pp` says the same in any chat:
   > SL-012 building · SL-014 waits for your approval · here: SL-014
5. When the slice closes:
   > **SL-014 is closed. Bring it to main?**
   > - Merge now: main comes in first and the tests run again
   > - Open a pull request
   > - Later

| When something goes wrong | What you would see |
|---|---|
| You close a chat half way | The next `/pp` finds the worktree with no session in it: "SL-014 was left in build. Continue it here?" |
| The code conflicts | The files and what each slice wanted; you decide. Nothing is merged until the tests pass |
| It merges and a test fails | "SL-014 and SL-012 work apart and not together", with the test. It is fixed on the slice's branch, not on `main` |
| The design changes meanwhile | The open slice brings it in and asks you to read the change, as today |
| You want to drop it | The folder goes. The branch stays, and it says so |

## The smallest design

`ppc` creates no worktrees of its own invention and keeps no list of who does what: git and Claude Code already do both.

| Slice | What | Size (guess, production lines) |
|---|---|---|
| **A. The guard judges by the file's checkout** | The state it reads is that of the checkout each written file is in. For Bash, the checkout of the folder the command runs in and each one the command names, so that the lock of one cannot be passed from another. **Built**: the two sessions of question 3 that went wrong were run again and are right | ~60 |
| **B. Two branches can be joined** | New ids look at every worktree of the clone, so two chats do not pick the same. `debt.yaml` is joined by entry and not by line | ~150 |
| **C. `/pp` starts and shows parallel slices** | Which planned slice can go beside the open ones; the worktree, from the local `main` or from the commit where the first slice started; the state of all | ~200 |
| **D. Closing brings it to main** | Bring `main` in, join the debt, run the tests, merge or open a pull request, remove the folder | ~150 |

At most **three** slices at a time: MAQA uses three, and no more than that was tried here.

**What does not change:** `L04` (per checkout), `active.json`, the slice files, change requests, the way a person approves.

### Two choices to make before B

| Choice | Options | Recommended |
|---|---|---|
| `debt.yaml` | Join it by entry in `ppc`, with no change of format · one file per entry, as the map's descriptions | Join by entry now. One file per entry when people merge on GitHub, where `ppc` does not run |
| Ids | Look at every local worktree · a short hash, as Beads does | Look at the worktrees now: ids stay readable. It cannot see another person's clone, so a team needs the hash |

Neither was tried.

One trap found: if the first slice was started on `main` and committed there, a worktree made from `main` inherits it as open and `ppc start` refuses
the second. Making the worktree from the commit where the first one started works, and merging it back while the first is still open gave 0 errors.

## The way to a team

- **Reserve:** push `slice/<id>` with its start commit. The second person's push is rejected (question 9).
- **See:** a draft pull request per slice.
- **Approve:** today anyone may approve anything. Roles are a decision to make first.
- **A board is a mirror.** The slices decide; a board only shows them. Two records of the same work drift.

| Board | For | Against |
|---|---|---|
| GitHub Projects | Nothing to install where the code is on GitHub; pull requests move their own cards | Only GitHub |
| Vibe Kanban | Starts agents from a card, in worktrees | Its own cards would compete with the slices |
| Beads | Made for agents; hash ids; claiming a task is one operation | A second store of tasks beside `.sddpp/` |

**Recommended first:** GitHub Projects, filled from the slices and never read back.

## Tools read, and what was taken

Documentation read on 2026-12-28; none was run and no code was copied.

| Tool | Decision |
|---|---|
| Claude Code [worktrees](https://code.claude.com/docs/en/worktrees) and [agent view](https://code.claude.com/docs/en/agent-view.md) (research preview) | **Use.** They isolate and show the sessions |
| Claude Code [agent teams](https://code.claude.com/docs/en/agent-teams) (experimental) | Not now: they do not isolate in worktrees |
| [MAQA](https://github.com/GenieRobot/spec-kit-maqa-ext) and `spec-kit-worktree-parallel`, Spec Kit extensions | Ideas only, since they start from Spec Kit's `tasks.md`: the state is written inside the worktree, names are fixed and reused, a cap of three, done means on `main`, cleaning never deletes a branch |
| [Worktrunk](https://worktrunk.dev) | The first to look at if installing dependencies per worktree becomes slow |
| Beads, Vibe Kanban | Later, for a team |
| Claude Squad (AGPL) | No: `claude agents` covers it |

## Try it yourself (about 15 minutes)

What only a person can say is whether two chats are comfortable. On a **copy** of the example, with pp-suite installed, two approved slices that do not wait for
each other, and no slice started:

1. In a terminal, in the copy: `git worktree add .claude/worktrees/slice-SL-006 -b slice/SL-006`
2. Open the copy in one VS Code window and `.claude/worktrees/slice-SL-006` in **another window**. Two chats in one window share a
   folder, so the second one would find the first one's slice.
3. Type `/pp` in each and start a different slice. Answer the panels as they come.
4. When both close, in the first window: "bring slice/SL-006 into main and run the tests".

Worth writing down: did you know at each moment which chat was which slice? Did both ask you at once? Would you have wanted a third?

## Limits

- One small project built by scripts and few real sessions, and one real project read back. No person used it.
- "Independent" was judged after the fact, by the files each slice ended up changing. Before building, only the components are known.
- Merging text says nothing about behavior, as question 5 shows: "merged without a conflict" is an upper bound.
- Cost of the real sessions: 1.43 USD.
