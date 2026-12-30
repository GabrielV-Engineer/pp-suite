# Plan: several slices at once, each in its own worktree

Started 2026-12-29, from the [spike of 2026-12-28](parallel-spike.md), which stays as the record of what was tried then. **This page is the only
place that holds the status of this work.** It covers one person with several chats, two or more; teams come later.

## Summary

**Since this was written**, PAR-01 to PAR-06 were built and merged ([status](#status)). The rest of this page describes what was found before them.

**Conclusion.** Two chats in two worktrees already work, and the pieces that protect one slice hold per worktree. Six things fail. Two of them say
nothing when they happen: a chat in a worktree can switch off the hooks of the main folder (PAR-01), and two chats can build the same slice, because
neither sees the other (PAR-02). The other four stop the work with an error or a conflict.

**Recommendation: do little.** Four small changes make it comfortable for one person: PAR-01, PAR-02, PAR-03 and PAR-05. PAR-02 and PAR-05 share
one helper that reads the other worktrees of the clone. PAR-03 is mostly a step of `/pp-audit` moved earlier: the main branch comes in **before** the
audit and not after the close. That one move avoided the `debt.yaml` conflict, and let the test that two slices broke together be fixed inside the
slice. Do not build what the spike called C (`/pp` offers and creates parallel slices) and D (closing merges by itself): between 10 % and 29 % of the
slices of the first real project could have gone beside another, and git and Claude Code already do those steps acceptably.

**Not only about parallel work.** PAR-06 also happens with one chat: two change requests open at the same time leave the project unable to start a slice.

**First step.** PAR-01, alone, in its own pull request: it is a hole in a protection, and a fix of a few lines was tried in a scratch copy.

If you never open a second chat, nothing here changes what you see, except that PAR-06 stops failing.

## Status

Levels: **urgent** can lose work, skip a protection or leave wrong data without saying so · **necessary** parallel work is not normal without it ·
**improvement** saves steps that can be done by hand · **not now** teams, rare cases, or no evidence.
Sizes are guesses: S under about 60 production lines, M under about 200, L more. States: pending, decided, in progress, done, dropped.
"Lab" means reproduced on 2026-12-29 as [described below](#how-it-was-reproduced).

| Id | Level | Problem | Evidence | Chosen solution | Size | Depends on | State | PR |
|---|---|---|---|---|---|---|---|---|
| PAR-01 | urgent | From a worktree with locked tests, a file tool can rewrite the main folder's hook settings and guard script, which are the ones that run for a session that moved in | [guard.py:694-695](../sdd-pp/extension/sddpp-guard/scripts/python/guard.py#L694-L695); lab: exit 0, where the same write by `Bash` gives 2 | Judge a write to the hooks by the session's checkout too | S | — | done | [#44](https://github.com/GabrielV-Engineer/pp-suite/pull/44) |
| PAR-02 | urgent | Two chats build the same slice: `ppc next` offers, and `ppc start` accepts, one that is open or closed in another worktree | [lifecycle.mjs:138](../tools/ppc/src/lifecycle.mjs#L138), [next.mjs:299-304](../tools/ppc/src/next.mjs#L299-L304); lab | `start` refuses it and `next` skips it, reading the clone's other worktrees | S–M | — | done | [#45](https://github.com/GabrielV-Engineer/pp-suite/pull/45) |
| PAR-03 | necessary | The main branch comes in after the close: `debt.yaml` conflicts, and a test the two slices break together is found too late to belong to either. With the `trunk` standard the step is never asked for | [audit.md, step 11](../sdd-pp/extension/sddpp-cycle/commands/audit.md#L182); [standards.mjs, `mergeAtFinish`](../tools/ppc/src/standards.mjs); lab | Bring the main branch in before the audit | S | PAR-04 for strict slices | done | [#48](https://github.com/GabrielV-Engineer/pp-suite/pull/48) |
| PAR-04 | necessary | A strict slice that brings in the main branch, or has another slice merged under it, can no longer close: `C06` blames it for the other slice's tests, and `ppc stop` refuses too | [gitcheck.mjs:232](../tools/ppc/src/gitcheck.mjs#L232); lab, both ways | `C06` leaves out tests that came from another closed slice | M | — | done | [#49](https://github.com/GabrielV-Engineer/pp-suite/pull/49) |
| PAR-05 | necessary | Two worktrees make the same `CR-` or `DEBT-` id. The two `CR-` files merge without a conflict; `T12` then stops everything until someone renumbers by hand | [changes.mjs:42](../tools/ppc/src/changes.mjs#L42), [debtfile.mjs:9](../tools/ppc/src/debtfile.mjs#L9), [audit.md:80](../sdd-pp/extension/sddpp-cycle/commands/audit.md#L80); lab | The next free id counts every worktree of the clone | S | PAR-02 (the helper) | done | [#47](https://github.com/GabrielV-Engineer/pp-suite/pull/47) |
| PAR-06 | necessary | Two design changes decided from the same revision end in a `C14` error in the history, and `ppc start` refuses every slice. **Also with one chat** | [gitcheck.mjs:161](../tools/ppc/src/gitcheck.mjs#L161); lab, one chat and two | `C14` accepts a request opened at an earlier revision; `apply-change` refuses a revision another worktree already took | S | second half: PAR-02 | done | [#46](https://github.com/GabrielV-Engineer/pp-suite/pull/46) |
| PAR-07 | improvement | Nothing written says how to work with two worktrees: from which commit to make one, what git leaves out, when to remove it | No page has it; lab for each trap | One short page or section, [contents below](#improvements) | S | PAR-02, PAR-03 | done | [#54](https://github.com/GabrielV-Engineer/pp-suite/pull/54) |
| PAR-08 | improvement | Removing the worktree of a closed slice deletes the captures of the real app without a word, often before the person has looked | Lab: `git worktree remove` exits 0 and the captures are gone. They stay out of git since [#38](https://github.com/GabrielV-Engineer/pp-suite/pull/38) | Document it: look first, or copy the folder | S | PAR-07 | done | [#54](https://github.com/GabrielV-Engineer/pp-suite/pull/54) |
| PAR-09 | improvement | With a branch per slice, a branch can be checked out in one worktree only, so "go to the main branch and merge" fails if the other one has it | Lab: git exits 128 and names the folder | Document it: the first folder stays on the main branch, slices go in worktrees | S | PAR-07 | done | [#54](https://github.com/GabrielV-Engineer/pp-suite/pull/54) |
| PAR-10 | improvement | The person picks the parallel slice and makes the worktree by hand (C in the spike) | The spike's sessions | Leave it by hand; `claude --worktree` makes the folder | M | PAR-02 | dropped | |
| PAR-11 | improvement | The person merges and removes the worktree by hand (D in the spike) | The spike's sessions | Leave it by hand | M | PAR-03 | dropped | |
| PAR-12 | necessary | `ppc reread --all`, which `ppc next` proposes after a design change, rewrites the file of a slice in progress in another worktree: bringing the main branch in then conflicts in that file | Seen in a trial with real chats; reproduced on the example | `reread --all` and `next` leave out a slice in progress in another worktree; it is reread in its own folder | S | PAR-02 (the helper) | done | [#51](https://github.com/GabrielV-Engineer/pp-suite/pull/51) |
| PAR-13 | urgent | Where the project has a `.venv`, Spec Kit writes the hooks with the relative path `.venv/bin/python`. In a new worktree, or from a subfolder, **also with one chat**, the hook does not start and the guard is off | Trial: the hook run by hand gives exit 127 in both cases. Claude Code's [hooks page](https://code.claude.com/docs/en/hooks), read on 2026-12-29: "The action proceeds" | `ppc init` writes `python3` in pp-suite's hooks, and reports a project that has the other | S | — | done | [#50](https://github.com/GabrielV-Engineer/pp-suite/pull/50) |
| PAR-14 | improvement | `.sddpp/map/map.md`, a generated file, conflicts when the main branch comes in, and the skill stops for the person | Trial: one of two slices stopped there, on the line of the counts | See [below](#what-the-trial-with-real-chats-showed) | S | PAR-03 | done | [#52](https://github.com/GabrielV-Engineer/pp-suite/pull/52) |
| PAR-15 | improvement | The guard refuses commands that write nothing: `git stash list` or `show` and a `grep` for `>>>` next to `active.json`, and reading ppc's guide for the map descriptions | Trial: four refusals in 168 calls | Those three are read as what they are; a script that carries the text `ppc reread` is still stopped, and the refusal says how to write it | S | — | done | [#53](https://github.com/GabrielV-Engineer/pp-suite/pull/53) |
| PAR-20 | not now | Teams: roles, reserving a slice between clones, ids that do not collide between clones, a board | Spike, question 9 | See [Not now](#not-now) | L | — | pending | |
| PAR-21 | not now | One file per debt entry | None beyond PAR-03 | See [Not now](#not-now) | L | — | pending | |
| PAR-22 | not now | Shared ports or local databases, a shared `git stash`, planning in two chats, two chats in one folder | **Assumptions, not tested** | See [Not now](#not-now) | — | — | pending | |
| PAR-90 | — | What to build was not known | — | The spike | — | — | done | [#33](https://github.com/GabrielV-Engineer/pp-suite/pull/33) |
| PAR-91 | — | A worktree had no seal, so its state could be changed unseen | `seal.test.mjs` | Each worktree has its own seal | — | — | done | [#32](https://github.com/GabrielV-Engineer/pp-suite/pull/32) |
| PAR-92 | — | The guard read the folder the session started in (A in the spike) | `test_checkouts.py` | A write is judged by the checkout it lands in | — | — | done | [#35](https://github.com/GabrielV-Engineer/pp-suite/pull/35) |
| PAR-93 | — | After moving into a worktree, the session start and the compaction notes named another slice; git options hid a write | `test_moved_session.py`, `test_guard.py` | Both ask the guard which checkout it is; options are read | — | — | done | [#36](https://github.com/GabrielV-Engineer/pp-suite/pull/36) |
| PAR-94 | — | Nothing asked to run the tests with the main branch in before a merge | `audit.md`, step 11 | A step after the close, with a branch per slice only; PAR-03 moves it | — | — | done | [#37](https://github.com/GabrielV-Engineer/pp-suite/pull/37) |

### What the spike did not see

- **PAR-01, PAR-04, PAR-06, PAR-08 and PAR-09** are not in it. It tried a design change made on `main` while a slice was open, which works; not two of them.
- **PAR-02 grew since.** In the spike a slice's start was committed. Since [#37](https://github.com/GabrielV-Engineer/pp-suite/pull/37) the
  approval and the start wait, uncommitted, for the close, so a new worktree never shows what is open elsewhere.
- **PAR-03 is simpler than B in the spike.** The spike proposed joining `debt.yaml` by entry, about 150 lines. Changing the order needs almost no code.

### What fails and what is only uncomfortable

| | |
|---|---|
| Works (lab, 0 errors) | Two light slices that touch different files, closed and merged · four light slices open at once in four worktrees, each bringing the main branch in before its audit, with debt ids given by hand · merging one into the main folder while another light slice is open there · a strict slice that brings the main branch in **after** its close |
| Fails without saying so | PAR-01, PAR-02 |
| Fails and says so | PAR-03 to PAR-06. Git or `ppc` stops, nothing is lost, and getting out takes hand editing |
| Uncomfortable | PAR-07 to PAR-11. An approval given in one folder is asked again in the other. A new worktree has no dependencies and no `.env` |

## Urgent

### PAR-01: a worktree can switch off the hooks of the main folder

While a slice is built, the guard refuses writes to Claude Code's settings and to the installed hooks (`R5` in [enforcement](enforcement.md)).
Since #35 a file is judged by the checkout it is in. When the main folder has no slice open, its hooks count as free, even for a session whose own
worktree has its tests locked. `CLAUDE_PROJECT_DIR` stays at the folder where the session started, so for a session that moved in, those are the hooks that run.
`Bash` is judged by both checkouts and refuses the same write.

| Proposal | For | Against |
|---|---|---|
| **a. Judge writes to the hooks by both checkouts: the file's and the session's** | Two lines in a scratch copy: both writes were refused, and the 133 guard tests passed | A chat in the main folder with no slice can still change them, as today between slices |
| b. Refuse them while any worktree of the clone has a slice open | Also closes that case | The person could not update pp-suite from the main folder while anything is open; the guard would read every worktree on each call |
| c. Document it as a known limit | No code | The protection is skipped with one ordinary write, and no later check sees it |

**Recommended: a.** The same file tools can also write the main folder's design from a building worktree. That stays as #35 left it: the edit lands
in another checkout, and `C14` reports a blueprint changed without a decision once it is committed. The other design files have no such check.

**Done when** `test_checkouts.py` has, and passes: with `CLAUDE_PROJECT_DIR` in `main` (no slice) and `cwd` in a green worktree, `Write` and `Edit`
on `main`'s `.claude/settings.json`, `settings.local.json` and `.specify/extensions/sddpp-guard/…` exit 2; and a worktree with no slice is still not locked by another one.

### PAR-02: two chats build the same slice

`ppc start` looks for a slice in progress only in its own folder. In the lab, SL-003 was open in the main folder, and in a new worktree `ppc next` offered
SL-003, and `approve-slice` and `start` accepted it. The first sign was a conflict in the slice file when merging the second copy, with the work done twice.

It also happens with a slice that is **closed**. By default `claude --worktree` starts from the remote's default branch, and pp-suite does not push
unless asked. In a worktree made from an `origin/main` that was behind, `ppc start` accepted a slice already closed on the local `main`.

| Proposal | For | Against |
|---|---|---|
| **a. `start` refuses, and `next` skips, a slice that another worktree of the clone has in progress or done.** The list comes from `git worktree list`, the state from each folder's `.sddpp/` | No new state to keep: git has the list. One worktree means no change. The same helper serves PAR-05 and PAR-06 | Does not see another clone, nor a slice closed on a branch no worktree has checked out |
| b. The branch `slice/<id>` is the reservation | Git refuses the same branch in two worktrees | Only with a branch per slice, and `ppc start` runs before the branch is made |
| c. Document it: name the slice (`/pp SL-006`) and set `worktree.baseRef` to `head` | No code | Rests on remembering, and forgetting costs a whole slice |

**Recommended: a**, with one line in `next`: "SL-003 is open in <folder>". An abandoned worktree would hold its slice, so the refusal names the folder and how
to remove it. The status is read as text, so a slice file
left with conflict marks still counts; a folder that is gone is skipped.

**Done when** a new test with real worktrees passes: a slice in progress, and one done, in another worktree are refused by `start` with the folder's name and not offered
by `next`; the next independent slice is offered instead; with one worktree, the output of both is the same as before, byte for byte.

## Necessary

### PAR-03: the main branch comes in too late

Three things go wrong when each slice closes first and is joined later:

- **`debt.yaml` conflicts** whenever both propose debt. Removing the conflict marks and keeping both sides gave invalid YAML; keeping one side gave `T13`. So no way of
  resolving it that was tried loses an entry unseen.
- **A test the two break together** shows up after the close. The repair is in no audit, and named `build(SL-…)` it fails `C10`.
- **With the `trunk` standard**, the one recommended without a remote, `ppc finish` prints no `merge`, so step 11 does not run at all.

In the lab, with the main branch brought into a light slice **before** its audit, the debt went in after the other slice's with no conflict, the broken test was
fixed in a `build(SL-006)` commit that the audit listed, and the merge ended with 0 errors.

| Proposal | For | Against |
|---|---|---|
| **a. Move the step before the audit**: if the main branch has commits this one lacks, `git merge --autostash` it, run the tests, then audit | Text of one skill. `--autostash` also worked with an uncommitted decision in `debt.yaml`, where a plain merge refuses | If both are audited before either is merged, the conflict is still there. Strict slices need PAR-04 |
| b. Join `debt.yaml` by entry in `ppc` | Solves the conflict whatever the order | About 150 lines (the spike's guess), and nothing for the broken test |
| c. Let git do it: `merge=union` in `.gitattributes` | One line | **Tried: it merges without a conflict and leaves invalid YAML** |
| d. Do nothing | Conflicts are seen, not silent | Every pair of slices that both propose debt stops at a conflict |

**Recommended: a.** Until PAR-04 is done, a strict slice brings the main branch in after its close, as today. For the conflict that is left,
document `git -c merge.conflictStyle=diff3 merge …`: keeping both sides then gave valid YAML in the two pairs tried, provided the ids differ (PAR-05).

**Done when** a test closes two light slices that both propose debt, in this order, and ends with no conflict and 0 errors from `validate` and `check-git`; and
the test of the skills' text finds the step before the audit input, for `trunk` too. That an agent follows it is seen only in a real session: **not tried**.

**Found while building it.** `.sddpp/active.json` enters git with a project's first close. If the first slices of a project go side by side, git refuses to bring the main branch
in before the audit (nothing is lost), so the skill leaves it for after the close.

### PAR-04: a strict slice cannot close once another slice's tests come in

`C06` compares every test file between the approved red commit and the end of the slice. Tests that arrive with a merge count as changed. In the lab this
happened in a worktree that brought `main` in, and in the main folder when another slice was merged while the strict one was open. Strict is the default cycle.

| Proposal | For | Against |
|---|---|---|
| **a. `C06` leaves out a test file when the change came from commits that another closed slice's audit lists** | Precise: those tests were approved or audited where they were written | Changes what a protection accepts, so it needs tests that attack it. **Not tried** |
| b. Count only what the slice's own line of history changed (`git log --first-parent`) | Few lines. Tried: both cases close, an own commit and an edit inside a merge are still caught, and 85 tests of `ppc` pass | **Tried and it opens a hole**: weakened tests in a side branch, merged in, are accepted |
| c. Document it: a strict slice brings the main branch in only after its close, and nothing is merged into a folder with a strict slice open | No code; closing first gave 0 errors in the lab | PAR-03 then does not cover the default cycle. Whoever forgets has no command to get out |

**Recommended: a**, with **c** written down meanwhile. The rows of `C06` in the contract and in enforcement change with it. `C07` compares the test script the
same way and was not tried.

**Done when** tests show that both lab cases close, and that `C06` still fires for a test changed in an own commit, inside a merge, and in a side
branch that belongs to no closed slice.

**Built as a, and stricter.** Every commit that touched the test, on any branch, has to be in another closed slice's audit, and no merge may have edited it. The tests the slice
itself had approved stay locked, whoever changed them. So a strict slice brings the main branch in before its audit, like a light one. Not covered: a squashed branch, whose
commit no audit lists (`C06` still fires, and the skill leaves the step for after the close), and `C07`, which still blames the slice for a test script another one changed.

### PAR-05: two worktrees make the same id

`ppc` takes the highest number it sees in its own folder. For debt, the agent does the same by the text of `/pp-audit`.

| Proposal | For | Against |
|---|---|---|
| **a. Count every worktree of the clone**, and print the next debt id (in `ppc show` or `ppc finish`'s refusal, to be chosen) so the agent does not work it out | Ids stay readable; reuses the helper of PAR-02 | Not seen: another clone, or a branch no worktree has checked out |
| b. A short hash in the id | Never collides, between clones too | Changes the contract and every id a person reads, for a case only teams have |
| c. A `ppc renumber` command | Repairs it whatever the cause | The error still happens, and it would edit audits that are closed |
| d. Do nothing | `T12` reports it; PAR-03 already avoids it for most debt | Change requests are opened in the middle of the work, before the main branch comes in, so they keep colliding |

**Recommended: a.** The number is taken when the file is written, so two chats would have to ask in the same instant to collide.

**Done when** a test opens a change request in each of two worktrees and gets `CR-0002` and `CR-0003`, and the same for debt of one component.

**Where the agent reads it.** `ppc status`, which `/pp-audit` already runs first, names the next free debt ids, only when another worktree took the ones this folder
would use. That an agent uses them is seen only in a real session: **not tried**.

### PAR-06: two design changes from the same revision block the project

`C14` asks that each commit that raises the blueprint's revision have a request opened **at the revision just before**. Three cases in the lab end in an
error in the history, and `ppc start` then refuses every slice:

1. **One chat, no worktrees**: two requests opened at revision 1, applied one after the other. The second goes from 2 to 3, and no request was opened at 2.
2. A worktree with a request opened at 1 brings in a `main` that is already at 2, and applies its own as 3.
3. Two worktrees each go from 1 to 2. Git merges both blueprints without a conflict, still at revision 2, and that merge changes the design without raising it.
   `ppc validate` reports only the repeated `CR-` id, not the design.

| Proposal | For | Against |
|---|---|---|
| **a. `C14` accepts a request opened at that revision or an earlier one, if that commit is the one that carries it out; and `apply-change` refuses when another worktree is already at that revision or later**, asking to bring it in first | The first half is meant for 1 and 2, the second for 3 | The first half must not let one accepted request cover several changes: it needs a test for that. **Not tried** |
| b. Document it: one design change at a time, on the main branch, brought in before opening the next request | No code; that order gave 0 errors | One chat with two open requests is ordinary use, and nobody would expect it to fail |
| c. Repair by hand inside the merge: revision 3, and the second request renumbered and set to revision 2 | Tried: 0 errors | Rewrites a record a person decided, and only works before the merge is committed |

**Recommended: a.** The first half is worth doing even if the parallel work is dropped.

**Done when** tests show case 1 and case 2 with 0 errors and the next slice starting; case 3 refused by `apply-change` with the other folder's name; and
`C14` still firing when one accepted request is followed by two raises.

**What it does not see.** `apply-change` compares with the worktrees of this clone at that moment. A cut from `additions.yaml` does not go through it, and neither does
a design raised on a branch no worktree has checked out: there, `C14` still reports the merge afterwards.

## Improvements

**Written on 2026-12-29** as a page of its own, because the README session still had `docs/how-to-use.md` in hand. That session then moved it into the
tutorial, as [step 13](how-to-use.md#step-13-build-several-slices-at-once), and removed the page, so that the recipe is in one place. The README links to that step.

**PAR-07, what the page would say.** It belongs in `docs/how-to-use.md`, which another session is editing, with a link from `README.md` and `README.es.md`
if the owner approves the text. **None of the three was touched here.**

- Keep the first folder on the main branch and put each parallel slice in a worktree of its own (PAR-09).
- With a remote and closed slices not pushed, set `worktree.baseRef` to `head` in Claude Code's settings, or make the worktree with
  `git worktree add <folder> -b slice/<id> main`. Claude Code's default is the remote's default branch.
- `.worktreeinclude` copies ignored files such as `.env`. Dependencies are installed by hand, or by asking Claude.
- One VS Code window per worktree (from the spike).
- Before removing a worktree, look at the captures of its slice, or copy `.sddpp/ui-checks/` (PAR-08). Git refuses to remove one with uncommitted work,
  but ignored files go without a warning, and Claude Code's own clean-up does not count them either.
- A slice brings the main branch in before its audit; `/pp-audit` says when it waits for the close.

**PAR-08.** Alternatives: `ppc` copies the captures to the main folder at the close, or they go back into git. The first writes outside its own checkout; the second undoes
#38. The captures can be taken again, showing the app as it is then, so documenting it is enough.

**PAR-10 and PAR-11.** About 350 lines by the spike's guess, for steps that take two git commands. Dropped on 2026-12-29. Reopen them if, after some weeks of real use, the person
reports that choosing the slice or joining it is what stops them.

## What the trial with real chats showed

On 2026-12-29, three chats (Claude Sonnet 5.6, `claude -p`) built three light slices of a real project at once, each in its own worktree, while the owner tried two
chats by hand in another one. PAR-12 came from the second trial and the rest from the first.

- **PAR-12.** One chat applied a design change and the person signed `ppc reread --all`, as `ppc next` proposed. The other chat, with a slice in progress, brought the main branch in and
  met a conflict in that slice's file. Nothing was lost, and the agent stopped, but git's own advice there is `git reset --hard`, which would drop the start of the slice. On the
  example, the same change without that slice in the reread came in with no conflict. So the design can change with several slices open; each one is reread in its own folder.
- **PAR-13.** The hooks need the standard library only, so the machine's `python3` runs them from any folder. `"onFailure": "block"` in a hook would stop every call when the guard
  cannot start; it was left out, because it would also stop the commands that repair it.
- **PAR-14.** `map.md` changed in every worktree without anyone asking, because the redraw at the session start wrote it too; that redraw now draws the page only. Two slices
  that close still change its line of counts, so `/pp-audit` settles a conflict in that file alone with `ppc map`, and stops for any other. No agent has had to follow the new text yet.
- **PAR-15.** Replaying the 168 calls of the trial's sessions through the new guard: three of the four refused now pass, and nothing that passed is refused by the change. The fourth, a Python script whose
  text named `ppc reread`, stays stopped, because the guard cannot tell a script that mentions a command from one that runs it.

**A second trial, the same day,** with these fixes in: two chats, two light slices, both closed.

- **PAR-12** was seen working: with one slice open, `ppc reread --all` signed the other three, named the folder of the open one, and that one was reread there.
- **PAR-13:** the hooks started in both new worktrees. Run by hand in a worktree with no `.venv` and from a subfolder, the guard refuses what it should.
- **PAR-14:** one slice brought the main branch in twice, the second time after the other had closed with a design change and a new map, with no conflict. So **no agent has yet had to settle one**
  in `map.md`.
- **PAR-15:** no refusal in 86 calls.
- Found on the way, and fixed after it: `ppc finish` counted a log in Markdown as production code (one chat blamed the lines of the design, which were never counted), and
  `ppc standards experience` read the word as a folder.

## Not now

| Id | Idea | What would have to happen |
|---|---|---|
| PAR-20 | Teams | A second person builds in the same project. The spike has the way: push the slice's branch to reserve it, hash ids, roles decided first |
| PAR-21 | One file per debt entry | With PAR-03 done, `debt.yaml` still conflicts often, or people merge on GitHub, where `ppc` does not run |
| PAR-22 | Two apps on one port or one local database; `git stash`, which all the worktrees of a clone share; `/pp-plan` in two chats inventing the same `SL-` id; two chats in the same folder | One of them happens in real use. All are **assumptions**. `T12` reports a repeated slice id |

## Decisions of the owner

On 2026-12-29 the owner accepted every recommendation below. The order is PAR-01 and PAR-02, then a trial with real chats, then PAR-03 and PAR-05;
the one-chat half of PAR-06 goes on its own.

| # | Decision | Recommended, and accepted |
|---|---|---|
| 1 | Build the small set (PAR-01, PAR-02, PAR-03, PAR-05), although the roadmap waits for you to try two chats | Do PAR-01 and PAR-02 now, since they fail without saying so. Then try two chats, and do PAR-03 and PAR-05 |
| 2 | PAR-04: may `C06` accept tests that come from another closed slice? | Yes, by proposal a, if you build strict slices in parallel. If your parallel slices are light, only document it |
| 3 | PAR-06: fix the case with one chat now? | Yes, apart from the rest: it is ordinary use |
| 4 | Drop PAR-10 and PAR-11 | Yes |
| 5 | PAR-08: is a warning in the documentation enough for the captures? | Yes |
| 6 | Where PAR-07 goes | A section in `docs/how-to-use.md`, once the README session has ended |

## How it was reproduced

A copy of `examples/todo-app` in a temporary folder, with pp-suite at `1ed5eb8`, git 2.98 and Node 24. SL-001 and SL-002 were closed through `ppc`, once per
cycle; each case ran on a fresh copy with real worktrees. The code of the slices was a few lines with real `node --test` tests. Approvals carried the fictional
name of the example. The scripts were not kept in the repository; these are the steps.

| Id | Steps | Result |
|---|---|---|
| PAR-01 | `main` with no slice, a worktree whose `active.json` says `green`. Give the guard a `Write` payload: `cwd` in the worktree, `CLAUDE_PROJECT_DIR` in `main`, file `main/.claude/settings.json`; again with the guard script | Exit 0 both. The worktree's own settings: 2. The same settings by `Bash`: 2 |
| PAR-02 | `ppc start SL-003` in `main`; `git worktree add` from `main`; there `ppc next`, `approve-slice`, `start`. Again with SL-003 closed on `main` and the worktree made from an `origin/main` that was behind | Offered and started, both times |
| PAR-03 | SL-003 and SL-006 in two worktrees, both proposing debt for the backend; close and merge both. Again with `main` merged into SL-006 before its audit | Conflict in `debt.yaml`. In the second order, none, and 0 errors |
| PAR-04 | The same two as strict slices; close SL-006, merge it into `main`, bring `main` into SL-003 (green); `ppc finish SL-003` | `C06` names `tests/del.test.js`, the other slice's; `ppc stop` refuses |
| PAR-05 | `ppc change-request` in both worktrees | `CR-0002` twice; after the merge, `T12` |
| PAR-06 | Two requests opened at revision 1, accepted, applied as 2 and 3 in one folder; `check-git`; `start` | `C14`; `start` refuses |
| PAR-08 | Close a slice whose audit names a capture, merge it, `git worktree remove` | Exit 0, no copy of the capture left |

**Limits.** No Claude session was run, so nothing here says how an agent behaves. The guard was given payloads built by hand, as its tests do. That a session which moved into
a worktree runs the main folder's hooks follows from Claude Code's [worktree page](https://code.claude.com/docs/en/worktrees), read on 2026-12-29
("`${CLAUDE_PROJECT_DIR}` remains the same: it still points at the directory the session started in"), and was not observed here. The defaults of `--worktree`,
`.worktreeinclude` and the clean-up come from the same page. The two fixes tried (PAR-01 a, PAR-04 b) were thrown away.

## Log

| Date | What |
|---|---|
| 2026-12-28 | Spike done (#33). The owner put the rest on hold until trying two chats |
| 2026-12-28 | Seal per worktree (#32), the guard follows the checkout (#35), moved sessions hear of their slice (#36), a branch per slice and one commit for its records (#37), all merged |
| 2026-12-29 | This plan: failures reproduced, levels and solutions proposed. Nothing built |
| 2026-12-29 | The owner accepted every recommendation: PAR-01 to PAR-09 decided, PAR-10 and PAR-11 dropped. Four slices at once tried in the lab: 0 errors. Nothing built yet |
| 2026-12-29 | PAR-01 and PAR-02 built, tests first, each on its own branch. Not merged, and not seen in a real session |
| 2026-12-29 | PAR-06 built, tests first: each revision needs a request of its own, and the first worktree to apply a request takes the number. Not merged, and not seen in a real session |
| 2026-12-29 | PAR-05 built before PAR-03, which counts on the ids being different, and before the trial with real chats, as the owner asked. Not merged, and not seen in a real session |
| 2026-12-29 | PAR-03 built: a change of the text of `/pp-audit`, with a test that closes two slices in that order. Not merged, and no agent has followed it yet |
| 2026-12-29 | PAR-04 built, tests first and attacked: the owner asked for it before the trial. Not merged, and not seen in a real session |
| 2026-12-29 | PAR-01 to PAR-06 merged, in the order #43 to #49. Next: the trial with real chats, which nothing here replaces |
| 2026-12-29 | Trial with real chats, in two projects. PAR-12, PAR-13 and PAR-14 came out of it, and the owner asked for all three |
| 2026-12-29 | PAR-12, PAR-13 and PAR-14 built, tests first and attacked. Not seen in a real session yet |
| 2026-12-29 | PAR-12, PAR-13 and PAR-14 merged (#50 to #52). PAR-15 built, tests first and attacked; the attack also found that `git diff --output` could empty a locked test, now closed |
| 2026-12-29 | PAR-07, PAR-08 and PAR-09 written as one page, now [step 13 of the tutorial](how-to-use.md#step-13-build-several-slices-at-once), with what the trial added: ignored files a new folder lacks, and changing the design with slices open |
| 2026-12-29 | PAR-07 to PAR-09 and PAR-15 merged (#53, #54). A second trial with two real chats: both slices closed, no conflict and no refusal |
