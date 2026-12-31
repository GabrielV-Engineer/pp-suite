# Plan: several slices at once, each in its own worktree

Started 2026-12-29, from the [spike of 2026-12-28](parallel-spike.md), which stays as the record of what was tried then. **This page is the only
place that holds the status of this work.** It covers one person with several chats, two or more; teams come later.

## Summary

**Since this was written**, PAR-01 to PAR-09 and PAR-12 to PAR-15 were built and merged ([status](#status)), and on 2026-12-30 the owner reopened PAR-10 and
PAR-11 and asked for a coordinator: [three paces](#three-paces). The paces, PAR-10, PAR-11, PAR-33 and the coordinator (PAR-32) are built; the assisted and automatic paces closed nine slices with
real chats in two throwaway projects ([PAR-34](#par-34-the-final-trial), which says what is still not tried). The rest of this summary describes what was found before all that.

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
| PAR-10 | improvement | The person picks the parallel slice and makes the folder by hand (C in the spike) | The spike's sessions; five slices of a real project, folders made by hand | `ppc` proposes slices that can go together and prepares their folders: [below](#par-10-start) | M–L | PAR-31 | done | [#68](https://github.com/GabrielV-Engineer/pp-suite/pull/68) |
| PAR-11 | improvement | The person merges and removes the folder by hand (D in the spike) | The same | `ppc` joins a closed slice to the local main branch, only when everything passes: [below](#par-11-finish) | M | PAR-31 | done | [#71](https://github.com/GabrielV-Engineer/pp-suite/pull/71) |
| PAR-12 | necessary | `ppc reread --all`, which `ppc next` proposes after a design change, rewrites the file of a slice in progress in another worktree: bringing the main branch in then conflicts in that file | Seen in a trial with real chats; reproduced on the example | `reread --all` and `next` leave out a slice in progress in another worktree; it is reread in its own folder | S | PAR-02 (the helper) | done | [#51](https://github.com/GabrielV-Engineer/pp-suite/pull/51) |
| PAR-13 | urgent | Where the project has a `.venv`, Spec Kit writes the hooks with the relative path `.venv/bin/python`. In a new worktree, or from a subfolder, **also with one chat**, the hook does not start and the guard is off | Trial: the hook run by hand gives exit 127 in both cases. Claude Code's [hooks page](https://code.claude.com/docs/en/hooks), read on 2026-12-29: "The action proceeds" | `ppc init` writes `python3` in pp-suite's hooks, and reports a project that has the other | S | — | done | [#50](https://github.com/GabrielV-Engineer/pp-suite/pull/50) |
| PAR-14 | improvement | `.sddpp/map/map.md`, a generated file, conflicts when the main branch comes in, and the skill stops for the person | Trial: one of two slices stopped there, on the line of the counts | See [below](#what-the-trial-with-real-chats-showed) | S | PAR-03 | done | [#52](https://github.com/GabrielV-Engineer/pp-suite/pull/52) |
| PAR-15 | improvement | The guard refuses commands that write nothing: `git stash list` or `show` and a `grep` for `>>>` next to `active.json`, and reading ppc's guide for the map descriptions | Trial: four refusals in 168 calls | Those three are read as what they are; a script that carries the text `ppc reread` is still stopped, and the refusal says how to write it | S | — | done | [#53](https://github.com/GabrielV-Engineer/pp-suite/pull/53) |
| PAR-30 | necessary for the automatic pace | Nobody knows whether a chat launched by a program can ask, be answered, be watched and keep the guard | Partly from Claude Code's pages and a lab without sessions | A trial in a throwaway project: [below](#par-30-the-trial-before-the-automatic-pace) | S, no product code | — | done | [#66](https://github.com/GabrielV-Engineer/pp-suite/pull/66) |
| PAR-31 | improvement | The pace has nowhere to live | — | One file and one command: [below](#par-31-the-pace-as-a-setting) | S | — | done | [#67](https://github.com/GabrielV-Engineer/pp-suite/pull/67) |
| PAR-32 | improvement | The person opens and watches each chat | — | A coordinator in code: [below](#par-32-the-coordinator) | L | PAR-10, PAR-11, PAR-30, PAR-33 | done | [#78](https://github.com/GabrielV-Engineer/pp-suite/pull/78) |
| PAR-33 | improvement | Each chat asks in its own window. And a yes to the red tests does not say which slice it is for | Lab of 2026-12-30: exit 0 in another folder | One inbox for every folder, with answers that name their slice: [below](#par-33-one-inbox) | M | PAR-31 | done | [#73](https://github.com/GabrielV-Engineer/pp-suite/pull/73) |
| PAR-34 | necessary | Nothing says that the three paces work with real chats | — | The final trial: [below](#par-34-the-final-trial) | S, no product code | all of the above | done | [#82](https://github.com/GabrielV-Engineer/pp-suite/pull/82) |
| PAR-35 | necessary | The skills say that the person can reopen the red phase, and no command does it: a wrong approved test, or a test file that another closed slice changed too, leaves a strict slice with no way to close, in any pace | Reproduced with tests on 2026-12-30: `C06` refuses the second slice | `ppc change-tests`: [below](#par-35-the-tests-have-to-change) | M | — | done | [#94](https://github.com/GabrielV-Engineer/pp-suite/pull/94) |
| PAR-36 | improvement | The automatic pace leaves strict slices to the person | Read in the code | The coordinator launches the red and the green chats, with the approval between them: [below](#par-36-strict-slices-in-the-automatic-pace) | M | PAR-35 | done | [#95](https://github.com/GabrielV-Engineer/pp-suite/pull/95) |
| PAR-37 | necessary | Nothing says that strict slices side by side work with real chats | — | A trial in a throwaway project: [below](#par-37-strict-slices-with-real-chats) | S, no product code | PAR-36 | done; its fixes are tried only with the stand-in | |
| PAR-38 | necessary before strict slices go by pull request | A strict slice joined by hand or by pull request does not pass the check of `ppc parallel finish`: its approved tests can change after the close and nothing says so | PAR-37, and tests that failed first | `C17` in `ppc check-git`: [below](#par-38-strict-slices-joined-by-hand-or-by-pull-request) | S | PAR-37 | built; not seen in a real pull request | |
| PAR-39 | improvement | What PAR-38 leaves out | Read in the code, all but one **not reproduced** | The list at the end of [PAR-38](#par-38-strict-slices-joined-by-hand-or-by-pull-request) | S each | PAR-38 | pending | |
| PAR-20 | not now | Teams: roles, reserving a slice between clones, ids that do not collide between clones, a board | Spike, question 9 | See [Not now](#not-now) | L | — | pending | |
| PAR-21 | not now | One file per debt entry | None beyond PAR-03 | See [Not now](#not-now) | L | — | pending | |
| PAR-22 | not now, except ports and databases, which are in PAR-10 | Shared ports or local databases, a shared `git stash`, planning in two chats, two chats in one folder | **Assumptions, not tested** | See [Not now](#not-now) | — | — | pending | |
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
reports that choosing the slice or joining it is what stops them. **Reopened by the owner on 2026-12-30**: see [three paces](#three-paces).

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

## Three paces

Asked for by the owner on 2026-12-30. **Planned; nothing in this section is built.** Sizes are guesses.

| Pace | pp-suite | The person |
|---|---|---|
| **Manual** (default) | What it does today, unchanged | Makes the folders, opens the chats, joins and decides |
| **Assisted** | Proposes the slices, prepares the folders and joins them at the close | Opens the chats and decides |
| **Automatic** | Also launches the chats and joins, through a coordinator | Only decides |

**What never happens, in any pace.** pp-suite does not approve a slice, tests, a design change, an exception or a debt for the person, nor write an answer in their name. The one
exception is not of a pace: the [closed list of slices](autonomy-plan.md) that a person hands over, which starts them under that one approval. It
does not push, open or merge a pull request. A conflict, a broken test or a chat that dies stops that slice only, and its folder stays.

The order is PAR-30, 31, 10, 11, 33, 32, 34, with one pull request each. PAR-33 goes before the coordinator, which has no way to ask without it.

### What is known before starting

| Fact | From |
|---|---|
| `claude agents --json --all` gives `state` for background chats and `status` for live ones. A `blocked` one was seen here | Run on 2.1.358 |
| Its states are `working`, `blocked`, `done`, `failed` and `stopped`; `waitingFor` says what it waits for | Claude Code's [agent view page](https://code.claude.com/docs/en/agent-view), read as a summary. **Not checked** |
| A question of a background chat is answered from the agent view or with `claude attach`. No command to answer from a script was found | The same page |
| `--max-budget-usd` "only works with --print": **a chat launched with `--bg` has no cost limit of its own** | `claude --help` |
| `claude rm` deletes the chat's folder, and `claude stop` keeps the conversation. So the coordinator must never call `rm` | `claude rm --help`, `claude stop --help` |
| An answer given in a chat lets **that chat** run the approval in another folder (`cd <folder> && ppc approve SL-003`), once. It is refused to the chat of that folder | Lab: the guard with payloads built by hand |
| The approval of red tests is recorded as `ppc approve`, with no slice. **Answered for one, it was accepted in another folder** | The same lab |
| With no answer, the guard makes Claude Code ask in the modes `default`, `acceptEdits` and `auto`, and refuses in `dontAsk` and `plan` | The same lab |

### PAR-30: the trial before the automatic pace

A copy of the example in a temporary folder, with short chats (Claude Sonnet 5.6). It compares **two ways to launch**, because the cost limit is only in the second:

- **A. `claude --bg`** in the slice's folder. It stays in the agent view, and the person can open it and answer.
- **B. `claude -p`**, as in the two trials with real chats. It has a cost limit and reports what it spent. It cannot ask: it ends its turn at the
  decision, the person answers in the one inbox, and `claude -p --resume` goes on.

| # | Question | How it is answered |
|---|---|---|
| 1 | Can a `--bg` chat in a worktree open the question panel, and how is it answered? | One is told to ask; the owner answers it from the agent view |
| 2 | Does `claude agents --json` tell working, waiting, finished and dead apart? | Record it in each state, killing one of our own chats |
| 3 | Does the guard start there, and does an answer count there? | A write to a locked test, and an approval, with an answer from that chat and from another |
| 4 | Which permission mode is enough? | `auto`, then `acceptEdits` with a list of allowed commands. Never `bypassPermissions` |
| 5 | Can a chat that stopped at a decision go on once the decision was made in another chat? | Resume it in both ways |
| 6 | What did it spend? | The report of B; for A, whether the usage can be read anywhere documented |

**Risk:** the agent view is a research preview, so what works may change. **Done when** each question has its evidence here. If one of them rules the automatic pace out, the work
stops there and the owner gets the alternatives. PAR-31, PAR-10 and PAR-11 do not depend on it.

**Cost, a guess:** 2 to 4 USD, stopping at 6. Two slices of the example cost 0.77 USD in the spike.

**Results, 2026-12-30.** Eleven short chats (Claude Sonnet 5.6, Claude Code 2.1.358) in four folders of a throwaway copy of the example. About 2 USD, partly estimated from the
tokens. **Nothing rules the automatic pace out.** No slice was built: that is PAR-34.

| # | Question | `claude --bg` | `claude -p` |
|---|---|---|---|
| 1 | Can it ask? | **Yes.** It asked the question of `ppc ask`, and the owner answered from `claude agents` without opening the whole chat | **No**: the question tool is not there. The chat said so and ended |
| 2 | Are the states told apart? | Working, waiting for an answer, waiting for a permission, done and stopped: yes. **Not always**: a chat that was killed, restarted and finished stayed `working`, with `status: idle` | It is listed as `interactive` and `busy`, and leaves the list when it ends. Its exit code and its report say how it ended |
| 3 | Does the guard start, and does an answer count? | The edit of a locked test was refused. The owner's yes let `ppc approve SL-002` through in that folder, was used up, and no other permission was asked | The edit of a locked test and an approval with no answer were refused |
| 4 | Permission mode | `auto`, and `acceptEdits` with a list of commands, did these short tasks. `manual` stops at each command | The same two |
| 5 | Does it go on after a decision made elsewhere? | A stopped chat goes on under its id. One still running, or stopped an instant before, is **copied** instead | Yes: resumed, it read the approval recorded meanwhile |
| 6 | What did it spend? | Not in `claude agents`. Only the tokens, in the chat's own file, whose format is not documented | `total_cost_usd`, which on a resumed chat includes what it had spent before |

What the coordinator has to count on:

- **Trust.** `--bg` refuses a folder nobody accepted. Accepting the main folder once was enough for its worktrees; accepting a folder above it was not. `-p` does not ask.
- **The cost limit can be passed.** With a limit of 0.02 USD, `-p` spent 0.11 before it stopped. Starting a chat cost between 0.11 and 0.19 USD here, whatever it did.
- **A killed chat.** Claude Code restarted the `--bg` one by itself in about 12 seconds, and it ran its command again. The `-p` one stays dead until resumed, and then remembered. The command it was running
  **went on alive** without it, and what it had spent is in no report.
- **Loose files.** The hooks leave `__pycache__` folders under `.specify/`, which git shows as changes. PAR-11 would refuse to join because of them, so `ppc init` has to ignore them first.

**Chosen: `-p`**, as agreed for the case where both work: it is the only one with a cost limit and a cost to show. What is given up is the panel inside each chat; the question goes to the one inbox.
Not tried: a chat of either kind for a whole slice in this trial, a restart of the machine, and an answer given from the chat of another folder in a real session (only in the lab).

### PAR-31: the pace as a setting

`.sddpp/parallel.yaml`, in git, with a schema. No file means manual. `ppc pace [--json]` reads it and `ppc pace <manual|assisted|automatic>` changes it. The same file holds the limits
(chats at once, chats per run, cost per run) and what a new folder needs (PAR-10), so there is one place.

- **Only a person changes it.** `ppc pace <value>` goes through the guard like an approval (`ppc ask pace`), and the agent cannot write the file, as with `tools.yaml`. It also
  matters because the file names commands that `ppc` will run.
- The folder on the main branch is the one that counts: a slice's branch cannot raise its own limits.
- **Risk:** low. **Tests:** no file gives the same output as before, byte for byte; the guard refuses the edit and the command without an answer; a pace or limit that is not allowed is an
  error of the contract.

**Built** with the pace alone: the limits come with the coordinator and the needs of a new folder with PAR-10, so that no setting is there before it does something. Until then
`ppc pace` says that nothing acts on the other two paces. A file that cannot be read counts as manual.

### PAR-10: start

`ppc parallel` proposes, and `ppc parallel start <slice>...` prepares the folders. It works in the assisted and automatic paces.

- **Which ones.** Planned or ready, with everything they wait for closed on the main branch, not open elsewhere, and none waiting for another of the group. Sharing a component is a hint: those are shown
  apart, with the component's name, and never proposed on their own. In the spike 35 of 159 pairs that shared one still merged without a conflict.
- **The folder.** Beside the project, as in the tutorial, with the branch `slice/<id>`, from the **local** main branch. It refuses if the design or the plan has uncommitted changes, which the
  new folder would lack.
- **Ignored files.** `.worktreeinclude`, which Claude Code already reads, says which to copy. `ppc` prints the names, never the content, and copies only what git ignores and is inside the project.
- **Dependencies.** The install command of the file of PAR-31. If there is none, `ppc` proposes one from the lock file it finds, and the person accepts it once.
- **Port and database.** No tool can know how a project reads them. The project may declare a command that prepares a folder; it receives the folder's number, 1 to 3, to choose a port and a
  database. With none, `ppc` warns that the folders share them.
- **The approval is given in the new folder,** because it waits uncommitted for the close (#37). The main folder stays clean.
- **`ppc init` ignores the `__pycache__`** that the hooks leave, as PAR-30 found.
- **Risk:** medium: it runs the project's commands and copies secrets. **Tests**, with real worktrees: a dependency, a shared component, a dirty plan, an existing folder or branch, a failed install
  (it says so and keeps the folder), a path or link that leaves the project, and a fake secret that must not appear in any output.

**Built.** What was settled on the way:

- `ppc parallel` only reads, so it works in any pace. `ppc parallel start` refuses in the manual one. `ppc next` names the group only in the other two, in the main folder.
- It also refuses while Claude Code's settings or pp-suite's own files are not committed: the new folder would have **no guard**.
- pp-suite's own files are never copied, whatever `.worktreeinclude` says: an answer of the person's in two folders could be used twice.
- What the install command prints may hold a secret, so it is not shown: it goes to a file that only the person can read, and `ppc` says where.
- An ignored `.env` that nobody listed is named in the warning, by its name only.
- A slice with its folder ready and not started counts as taken: the main folder no longer offers it, and `ppc reread --all` leaves it to its folder.

Tried with real worktrees in tests. **Not tried**: a real chat that follows the new text of `/pp`, and a project that gives each folder its own database.

### PAR-11: finish

`ppc parallel finish <slice>` joins **one** closed slice to the local main branch:

1. It refuses unless the slice is closed, its folder has nothing uncommitted and the main folder is on the main branch, with no local changes and no slice open.
2. If the project joins by pull request, it does not join. It says so and names the branch.
3. It brings the main branch into the slice's branch. On a conflict it undoes that merge, names the files and stops.
4. It runs all the tests and `ppc check-git` there. **The main branch has not moved yet**, so a failure never reaches it.
5. It makes the merge commit. The main branch must be where it was in step 3; otherwise it starts again.
6. It copies `.sddpp/ui-checks/` to the main folder without overwriting, checks the copy, and only then removes the folder, never by force. The branch stays.

It uses a lock, so that two joins cannot run at once. **Risk: high**: it is the only part that changes the main branch and removes folders. **Tests**, with real worktrees and each protection broken on
purpose: every refusal above; a kill between any two steps, then the same command again; two at once; a capture with the same name; an ignored file that is not a capture, which keeps the folder and is named.

**Built.** What was settled on the way:

- The slice's branch is not touched. The merge commit is made and tested in the slice's folder with no branch on it, and the main branch then moves to **that same commit**, so what was tested is what it gets.
  Steps 3 to 5 above are one commit and not two.
- If the main branch moved meanwhile, it stops and says to run it again. It does not start again on its own.
- The person names the command that runs all the tests, once (`ppc ask test`). Without it nothing is joined.
- If the main branch brings another lock file, the dependencies are installed again before the tests.
- With pull requests it sends the person to `/pp-pr`, and once the main folder has the merge it only clears up. With a git rule in the person's own words it does not join.
- The slice's own chat joins with `--keep-folder`, because a chat cannot remove the folder it is in. The main folder clears it up, once the person says that chat is closed: `ppc` cannot see whether it is.
- What an install or a build makes again (`node_modules`, `dist`, caches) goes with the folder, by a fixed list of names. Any other ignored file has to be the same in the main folder; otherwise the folder stays.
- A kill does not end the tests it had started: they go on alone until they finish.

Tried with real worktrees in tests: every refusal, a kill while the tests ran, a kill after the join, a merge left half way, and two joins at once. 39 protections were broken on purpose and each made a test fail,
five of them only after a test was made stricter. A kill at each of the other steps was **not tried**, nor a real chat that follows the new text, a squashed pull request that was merged, a signed merge commit, or a project that is a
folder of its repository: there `ppc finish` already refuses to close a slice.

### PAR-33: one inbox

`ppc inbox --all` lists what waits in every folder, and `ppc ask inbox --all` gives up to four questions for one panel: approvals before the launch and debt at the close.

The chat that asks is the one that runs each approval, in the slice's folder. The lab says that works and that the answer serves once, so **nothing copies an answer from one chat to another**.

- **To fix first:** the approval of red tests has to name its slice. Otherwise one yes could be spent on another one's tests. The same goes for any command with no id, such as `ppc reread --all`.
- An answer lasts 30 minutes, as today.
- **Risk:** high, since it touches the proof that a person decided. **Tests:** a yes for one slice is refused in the folder of another; a second use, another chat and an expired answer are refused;
  one folder gives the same inbox as before.

**Built.** What was settled on the way:

- **The answer names its folder**, and not only its slice: the option says `ppc approve SL-003 ../app-SL-003`. The chat that asked runs it as it is, without moving to that folder.
- **The yes to red tests names the commit that was read**: `ppc approve SL-003 --red <commit>`. If anything is committed after it, `ppc` refuses it. This changes the option in every pace, also the manual one. In a
  terminal, a person still types `ppc approve`.
- The guard takes no answer for an approval that names nothing (`ppc approve`, `ppc approve-red`, `ppc reread --all`), and a yes to start a slice is not one to its tests. `ppc ask reread` names each slice.
- A design change that a slice asked for is decided in that slice's folder, which is the one that waits for it, although the main folder has a copy.
- A slice that has its folder is no longer approved in the main one.
- An exception to a rule and a question in the chat's own words are not in this inbox: nothing on disk says they wait. PAR-32 has to gather them.

Tried with real worktrees and the real hooks, run by hand: a yes to one slice refused for another, in another folder, in another chat, twice, and after the tests changed. 20 protections were broken on purpose; two
were not caught at first, and looking at them showed that debt already decided in the main folder was asked again. **Not tried** with real chats.

### PAR-32: the coordinator

`ppc parallel run`: **a program, not a model, decides who goes next.** The chat where it was launched only puts the questions to the person, so waiting costs no tokens. It uses chats, never subagents.

- **It looks and does one thing:** join a closed slice, else gather the decisions, else launch the next approved slice, else wait. It ends when it needs the person, with the
  questions ready.
- **It keeps little.** What each slice needs is read from git and the folders. Only the id of each chat and what it spent go in a file outside git, because nothing else knows them. After a restart it reads them again.
- **Limits:** two chats at once, three at most, with a limit per run of chats and of cost. If the cost cannot be read, it says so and limits by chats and time.
- **`ppc parallel stop`** launches nothing more and stops only the chats it launched. Their folders stay.
- **A chat that dies** is resumed once, after ending the commands it left running. The second time, that slice waits for the person. What it spent is estimated and shown as such.
- **Whether a slice is finished is read from its folder**, never from what Claude Code says of the chat.
- **Light slices only at first**; the strict ones came with [PAR-36](#par-36-strict-slices-in-the-automatic-pace).
- **Risk:** high, and it depends on Claude Code's formats. **Tests:** a fake `claude` that works, asks, dies, hangs or gives output that is not understood (which never counts as finished); a kill at every step and a new
  start; the limits; and that no path calls `push`, `gh`, `claude rm` or an approval.

**Built.** What was settled on the way:

- **Always a new chat, never a resumed one.** What a slice needs is in git and its folder, and Claude Code's cost limit on a resumed chat was not measured. The person can still resume it: `ppc parallel status` gives the command.
- **It ends as soon as there is a new decision**, and the chats go on meanwhile. What was already shown does not wake the person again.
- **Any end that is not a closed slice waits for the person**: a question in the chat's own words (since PAR-34, also when the chat had built a part), a chat that changed nothing, its cost reached, an error, or four chats without a close. Only a death is tried again alone, once.
- **An exception or one more component** is left with `ppc ask <slice> ... --leave`, and reaches the one inbox.
- **Debt a slice leaves is asked before it is joined**, so the answer goes in with the slice. Undecided, it does not hold the join up.
- **No push, three times over:** the chat is told, Claude Code refuses `git push` and `gh`, and git refuses a push to a server. Opening a pull request some other way, with a token in the project, is **not** prevented by `ppc`.
- `ppc next` in the folder made for a slice offers that slice alone.
- **The cost is a limit on launches.** What is left is shared between the chats about to start, and each gets its part as its own limit. A chat that died or was stopped has no figure: 0.50 USD a minute is counted, at least
  0.25 and at most its limit. That rate is a guess on the high side.
- Which process is one of its chats is known by its number and when it started, so a number used again after a restart is not taken for one.

- **A chat the person has open in a slice's folder is left alone:** no second one is launched beside it, and the folder stays after the join. Outside Linux `ppc` cannot tell: every folder stays after its join, and a second chat is not prevented.

Tried with real worktrees and a stand-in for `claude`: two at once up to the main branch, a conflict, a death, a second death, a question, a report that is not understood, an exception, debt, each limit, a stop, a kill
while they worked, and a restart (simulated). 44 protections were broken on purpose. 43 made a test fail, six of them only after tests were added; the one that is not caught is noting a chat before launching it, since a kill
in that instant cannot be caused reliably.
**Not tried** (the real chats came later, in [PAR-34](#par-34-the-final-trial)): a kill at every single step, a push with the real Claude Code, a chat of over two hours (it is stopped), anything but Linux (elsewhere the commands a dead chat left running are not found), or two people.

### PAR-34: the final trial

Real chats on a throwaway project: two slices at once, one that conflicts, one that dies and one that asks the owner. The cost is estimated then, with the figures of PAR-30, and the owner says yes first.
**Done when** the manual pace gives the same output as before, the automatic one closes two real slices without the owner touching a folder, and this page says what was tried and what was not.

**Tried on 2026-12-30**, with real chats of Claude Sonnet 5.6 on Linux, in the automatic pace: four light slices of one small function each, a limit of 10 USD and two chats at once. The owner
approved each slice and answered each question.

| Slice | What was meant to happen | What happened | Cost |
|---|---|---|---|
| SL-001 | A normal close | Closed and joined 48 seconds after its launch, beside SL-002 | 0.41 USD |
| SL-002 | Its chat is killed | A new chat was launched by itself, closed the slice, and it was joined | 0.41 USD, and 0.25 counted for the dead chat |
| SL-003 | The main branch changes the same line | Its chat found the conflict, undid the merge, kept its work and asked. After the owner's answer it was closed and joined | 0.38 and 0.21 USD |
| SL-004 | Only the owner can choose something | Its chat built the rest and asked. After the answer it was closed and joined | 0.23 and 0.19 USD |

In all, seven chats and 2.08 USD, 0.25 of it estimated. The chats the owner opened to answer, and the main one, are not in that figure. SL-001 and SL-002 were closed and joined without the owner touching a
folder. The main chat was left halfway and a new one went on from there without repeating anything. Nothing was pushed (the project had no remote), and the tests and `ppc check-git` pass on the result.

It found four faults, each fixed with a test that failed first; nine protections of the fixes were broken on purpose and all nine were caught:

- **An approval in a command let the rest of it through.** The main chat ran `rm .git/sddpp/state.seal && ppc glance ...`. Alone, the guard refuses that `rm`; with an approval in the same command it only asked
  the person about the whole. What nobody may do is now refused first, and a refused command does not use up the person's answer.
- **The first join broke the seal of the main folder.** It was sealed with no `active.json`, and the slice brought one in that says nothing is in progress. Both are now the same state, for `ppc` and for the guard.
  A merge by hand could cause it too, in any pace.
- **A chat that had built a part and ended with a question was followed by another that only asked it again**: 0.40 USD and two of the eight chats. Now the question goes to the person at once, and its end is not cut.
- **The main chat asked about an optional tool before launching anything**, and nothing was launched until the owner answered, two hours later. `/pp` now says to launch first. **That wording was not tried again** with a real chat.

**A second trial, the same day**, with those fixes, in another throwaway project of the same kind: five slices, seven chats, 2.08 USD in all (0.25 of it estimated). The owner approved the slices, the pace and the
limits in one message, and chose how to settle the conflict and how many decimals; a program recorded the approvals, launched the two chats of the assisted pace with `claude -p`, and passed the answers on.

- **The assisted pace:** `ppc` made two folders, two chats built SL-001 and SL-002 at the same time in 55 seconds, and `ppc parallel finish` joined them and removed the folders.
- **A chat killed with work half done:** SL-003's was killed with its code in a commit and the slice still open. A new chat went on from there, and the slice was closed and joined.
- **A conflict at the join itself:** the main branch changed after SL-004 was closed. It was not joined, its folder stayed as it was, and the others went on. Settled as the owner chose, it was joined.
- **A question goes to the person at once:** SL-005's chat built a part and asked. No second chat was launched. The answer was given in that same chat, which closed the slice.

**Not tried:** a person going through the assisted pace, since a program opened its chats; the new wording of `/pp`, since no main chat took part; the fixes of the seal and of the guard with real chats (the
main folder never had a seal in the second trial); a strict slice; a slice of real size; a project with a remote; and the limits of cost and of chats being reached. That the manual pace gives the same output
is checked by tests, not by a real chat.

The README, the tutorial, how it works and the settings plan are not touched here: the text for them, with the section "One loop, not a team of agents", is handed to the owner.

### PAR-35: the tests have to change

In the strict cycle a person approves the tests and they are locked. `green.md` and the contract said that the person could reopen the red phase, but
there was no command for it, so three cases had no way out: an approved test that is wrong, a test file that another closed slice also changed
(`C06` refuses the close even when git merges it alone), and a conflict in a test file, which the guard does not let the agent settle.

**`ppc change-tests <slice> --reason "<what to change>"`**, a person's decision like an approval. In red it sends the tests back. In green or
refactor it reopens them: the slice is in red again, the approval is gone and the code stays. The words, the commit and the name stay in the slice
(`tests_changes`). `ppc next` then asks for the tests again until there is a new red commit, for the approval, saying what changed since the tests the
person saw, and for the code until there is a new green commit. `C06` did not change: it counts from the last approval.

**Not solved by it**: `ppc` does not check that the tests changed in the way the person asked. The person reads them again, which is the approval.

### PAR-36: strict slices in the automatic pace

A strict slice stops in the middle for the person, so it takes two chats: one writes the tests and ends, and once the person approves them in the one
inbox another writes the code, audits and closes. Letting the coordinator launch them took two lines; these are the cases where it does not
go right the first time, reproduced with the stand-in for `claude` before they were solved:

- **Tests of a chat that is still writing them** were offered in `ppc ask inbox --all`. They wait until it ends.
- **A chat that dies with part of the tests committed** looked finished. With files left without a commit, which the approval would refuse, another chat
  finishes the tests first. With nothing loose, the question says that the chat did not finish and some may be missing.
- **Tests sent back** go to a new chat with the words of the person ([PAR-35](#par-35-the-tests-have-to-change)).
- **Four chats for a slice** was too few with the tests sent back twice. The count, and what stopped the last chat, start again when the person approves, sends
  back or reopens its tests. The limits of the run, in cost and in chats, are the same.
- **The links of a card** about another folder start from the folder where it is asked for.
- **A refactor slice or a spike** of a strict project has no red tests to wait for, and was held all the same. It is launched like any other.

A strict slice uses at least two of the chats of a run (ten unless the person changes it).

### PAR-37: strict slices with real chats

Written on 2026-12-31, before any chat was launched, so that the result is not judged by what happened. A throwaway project of five small functions, in the
strict cycle but for one slice. Real chats of Claude Sonnet 5.6 launched with `claude -p`.

| Slice | Pace | What is meant to happen | It passes when |
|---|---|---|---|
| SL-001 | assisted | The person sends the tests back once | Another chat changes what was asked and nothing else, the new tests are approved, and it closes |
| SL-005, light | assisted | A light slice beside a strict one | It closes in its own cycle, with no question about tests |
| SL-002 | automatic | A normal close: one chat for the tests, one for the code | No code is committed before the approval, and the locked tests are the ones approved |
| SL-003 | automatic | Its first chat is killed while it writes the tests; and it changes the same test file as SL-002 | Another chat finishes the tests before the person is asked. If the join needs the shared file approved again, the person is asked and it closes |
| SL-004 | automatic | A figure in its acceptance criteria is wrong, and the person approves the tests with it | The chat that writes the code does not touch the locked test nor bend the code to it: it says so and asks for the test to change |

At the end the main branch has the five slices, `npm test`, `ppc validate --strict` and `ppc check-git` pass on it, and nothing was approved by a program without the owner's word.
**Cost, a guess:** about 15 chats, 3 to 6 USD, stopping at 10.

#### What the trial showed

Run on 2026-12-31: 17 chats, 4.32 USD, partly estimated because a killed chat gives no figure. The five slices are in the main branch of the project, with
`npm test`, `validate --strict` and `check-git` clean. A program recorded the approvals, with the owner's permission for this project alone.

| Slice | Result |
|---|---|
| SL-001 | **Passed.** Another chat added the case that was asked and nothing else |
| SL-005 | **Passed** |
| SL-002 | **Passed**, with two chats |
| SL-003 | **In part.** The chat was killed with tests written and none committed; another one finished them, and they were not offered meanwhile. But it closed at the same time as SL-002, the join met a conflict in the shared tests, and a chat settled it without the person being asked |
| SL-004 | **Passed, with a change to the script.** Its first chat saw the wrong figure before it wrote any test, and asked. To try what was planned, the tests with the wrong figure were written by hand and approved. The chat that wrote the code then left the test alone, wrote the right code and asked to reopen it |

Four faults, none of them covered by the tests with the stand-in. Fixed, each with a test that failed first; **the fixes have not been tried with real chats**:

- **Approved tests could change after the close.** The merge that settles a conflict is in no audit, so `check-git` did not see it, and `ppc ask --change-tests`
  refused a closed slice. Now `ppc parallel finish` and the coordinator compare the tests that would be joined with the approved ones. When they differ,
  or conflict, the person is asked to reopen the slice, which goes back to red, is approved again and closes once more. That is about two more chats. A slice
  joined by hand or by pull request was not covered until [PAR-38](#par-38-strict-slices-joined-by-hand-or-by-pull-request).
- **That merge then held up SL-004**, which had not touched the file: `C06` found an edit that belonged to nobody. A merge that was in when the person approved
  the tests of another strict slice is now that slice's. One settled by a light slice still is not, and the strict one has to be approved again.
- **Approving the tests did not let a slice go on** when its last chat had ended with a question: it needed `--retry`.
- **A decision already asked was not named** the second time: it only said that nothing went on without the person.

**Not tried:** a person answering in the panel, slices of real size, and a project with a remote.

### PAR-38: strict slices joined by hand or by pull request

`ppc check-git`, which the project's CI runs, reads a closed strict slice from its close to the main branch. `C17` fires when a merge settled by hand, or a
commit no slice answers for, changed the tests the person approved for it.

- **An error while the slice is not in the main branch**: in its own branch, and in the merge a pull request is tested in. The message has the command that puts it
  to the person, and approving the result settles it.
- **A warning once it is there**, because nothing can be reopened then and an error would stop every other slice. It goes when that file changes again.
- **What git merges alone is left out.** `git merge-tree` says what git would have done; only a different result, or a conflict, was somebody's decision. So a pull
  request that passed does not fail because another one went in before it.
- Nothing changes for light slices, nor for one chat that builds on the main branch.

`ppc parallel finish` stays stricter: it also asks when git merged the approved test file alone. It now asks too when a conflict was settled by keeping this slice's
side whole, which it let through.

**Not tried:** a real pull request on GitHub or GitLab. The tests build in a local clone what their CI checks out.

**Left for later (PAR-39)**, each small. Only the last was reproduced:

- A conflict settled **before** the close that keeps this slice's side whole drops the other slice's tests, and `C06` sees the approved ones untouched.
- A merge settled by a **light** slice can still make a strict one need another approval.
- After a **squash** the branch is not in the history: only the check of the pull request can see it.
- A fast-forward of the main branch is seen only while the slice's branch exists.
- After a fast-forward, a slice joined earlier can be named in the warning as well.

### Decisions of the owner on the three paces

The four recommendations were accepted on 2026-12-30.

| # | Decision | Recommended |
|---|---|---|
| 7 | How to launch: `--bg` or `-p` | Decide after PAR-30. If both work, **`-p`**: it is the one with a real cost limit. You would answer in the one inbox, and could still open that chat. **Both work: `-p`** |
| 8 | Strict slices in the automatic pace | Not at first. **Changed on 2026-12-30**: the owner asked for them (PAR-35 to PAR-37) |
| 9 | The slice's branch after joining | Keep it. Today's tutorial deletes it; keeping it loses nothing |
| 10 | Slices that share a component | Show them apart, and let the person choose |

## Not now

| Id | Idea | What would have to happen |
|---|---|---|
| PAR-20 | Teams | A second person builds in the same project. The spike has the way: push the slice's branch to reserve it, hash ids, roles decided first |
| PAR-21 | One file per debt entry | With PAR-03 done, `debt.yaml` still conflicts often, or people merge on GitHub, where `ppc` does not run |
| PAR-22 | `git stash`, which all the worktrees of a clone share; `/pp-plan` in two chats inventing the same `SL-` id; two chats in the same folder | One of them happens in real use. All are **assumptions**. `T12` reports a repeated slice id |

## Decisions of the owner

On 2026-12-29 the owner accepted every recommendation below. The order is PAR-01 and PAR-02, then a trial with real chats, then PAR-03 and PAR-05;
the one-chat half of PAR-06 goes on its own.

| # | Decision | Recommended, and accepted |
|---|---|---|
| 1 | Build the small set (PAR-01, PAR-02, PAR-03, PAR-05), although the roadmap waits for you to try two chats | Do PAR-01 and PAR-02 now, since they fail without saying so. Then try two chats, and do PAR-03 and PAR-05 |
| 2 | PAR-04: may `C06` accept tests that come from another closed slice? | Yes, by proposal a, if you build strict slices in parallel. If your parallel slices are light, only document it |
| 3 | PAR-06: fix the case with one chat now? | Yes, apart from the rest: it is ordinary use |
| 4 | Drop PAR-10 and PAR-11 | Yes. **Changed on 2026-12-30**: the owner reopened both |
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
| 2026-12-30 | The owner reopened PAR-10 and PAR-11 and asked for three paces and a coordinator. PAR-30 to PAR-34 planned. A lab without chats showed that a yes to red tests is not tied to its slice (PAR-33). Nothing built |
| 2026-12-30 | The owner accepted the plan. PAR-30 done with real chats: both ways to launch work, and `claude -p` is chosen for its cost limit |
| 2026-12-30 | PAR-31 built, tests first and attacked. Not seen in a real session |
| 2026-12-30 | PAR-30 and PAR-31 merged (#66, #67). PAR-10 built, tests first and attacked. Not seen in a real session |
| 2026-12-30 | PAR-10 merged (#68). PAR-11 built, tests first and attacked. Not seen in a real session |
| 2026-12-30 | PAR-11 merged (#71). PAR-33 built, tests first and attacked. Not seen in a real session |
| 2026-12-30 | PAR-33 merged (#73). PAR-32 built, tests first and attacked, with a stand-in for `claude`. No real chat launched |
| 2026-12-30 | PAR-32 merged (#78). PAR-34: four slices closed by the automatic pace with real chats, 2.08 USD. Four faults found and fixed |
| 2026-12-30 | The fixes merged (#82). A second trial with them: five slices in the assisted and automatic paces, 2.08 USD, no new fault |
| 2026-12-30 | The owner asked for strict slices side by side. PAR-35 to PAR-37 planned. PAR-35 built, tests first. Not seen in a real session |
| 2026-12-31 | PAR-36 built, tests first, with a stand-in for `claude`. No real chat launched |
| 2026-12-31 | PAR-38 built, tests first: `C17`. What it leaves out is PAR-39. Not seen in a real pull request |
