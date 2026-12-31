# Plan: build several slices in a row without asking before each one

**Status: built** (AUT-01, AUT-02 and AUT-03), with tests, and tried in a few real sessions on 2026-12-31. Written on 2026-12-31. This page is the only place that holds
the status of this work. The owner approved the plan, the [texts](#what-the-person-reads) and what the [measurement](#what-was-measured) changed.

## Why

A person approves each slice, debt and design change with a click. Even the automatic pace stops at each one. For a list of small slices the person
has already read, the second and third click add little. The aim is fewer of those interruptions, with the same guarantees, and nothing new for a
person who does not want it.

It is not a mode that is always on. A person hands over a **closed list of slices**, once, and it ends by itself.

## What was decided

By the owner, on 2026-12-31:

- The person hands over a closed list. Any rule that settles something without asking works only inside that list.
- The person chooses how often it stops for them to look.
- Offering it is never one more question. By default pp-suite does not mention it.
- It is understood without knowing the command, `ppc delegate`.
- It works the same with one folder and with several.
- The settings screen is built apart; its plan has [a note](settings-plan.md) for this.

## Two ways in, one path

| Way in | When |
|---|---|
| **In the person's own words** | "Build these four on your own", "go on without asking me". If they do not say which, pp-suite proposes the ones that can go |
| **One more option in the question that approves a slice** | Only if they asked to be offered it. The number of questions does not change |

Both lead to the same explanation and the same question. Neither starts anything by itself.

## What the person reads

`ppc` gives the texts in English and the chat may say them in the person's language, as with every question today. No text says "delegate" outside
the command, and each slice goes with its title.

**The option, when they asked to be offered it.** *Build this one and the next 3 without asking me each time.* "First I explain how it would go;
nothing starts yet".

**1. The explanation, in the chat**

> **Build 4 slices in a row, almost without supervision**
> 1. See the cart · 2. Change quantities · 3. Empty the cart · 4. Save for later
>
> **Without asking you:** start each one, write its tests and code, review it and close it. Small debt is written down, and you see it at the end.
> **Still asking you:** design changes, new screens, size exceptions, debt that matters, new dependencies.
> **Never:** deploy, or merge a pull request.
> **The risk:** if the first one is wrong, the next ones can be built on top before you see it. That is why you choose how often I stop.
> **It ends** when the four are closed, or on 7 January. To stop before, say "stop".

It also says which slices cannot go and why. For strict slices it adds that the person still approves their tests. With the automatic pace, it adds
how many chats there will be and the most they may spend.

**2. One question**

> **Build these 4 slices without asking you before each one?**
> - **Yes, and stop after each one.** You look at it before the next one starts
> - **Yes, and stop when 2 wait for you to look.** Fewer interruptions; 2 can be built before you see them
> - **Yes, without stopping until the end.** All 4 can be built before you look at any: if the first goes wrong, the rest are built on it
> - **No, keep asking me.** Everything stays as it is now

Another number goes in "Other", and the question comes back with it, as `ppc ask cost` does today.

**3. While it works**, one line in each message:

> Building without asking you: 2 of 4 done · 1 waits for you to look · I stop when 2 do

**4. When it stops**

> **I stopped so that you can look at 2 slices.** *(what each one built and how to try it)*
> - **I looked, go on**
> - **Something is wrong.** Nothing more is built until we decide how to fix it
> - **Stop.** Go back to asking me everything

**5. When it ends**

> **The 4 slices are built.** 2 wait for you to look. 3 small debts were written down without asking you: *(the list)*. Nothing was deployed.
> From here on I ask you before each slice again.

Then one question for all the small debt: pay it in a slice, or leave it on the list.

## What was measured

On 2026-12-31, read only, over the panel answers and the git history of two projects. It replays what would have been handed over if the person had
taken **every** chance: from each slice, the next ones that already existed, started within 7 days and reached their start with the same text. So it
is **an upper limit**, from one person.

| Lists of up to 5 slices | First real project | Trial project |
|---|---|---|
| Closed slices, and how many fit in a list | 83, 73 (20 lists) | 12, 10 (2 lists) |
| Why a list ended early | 15 the next one was not written yet · 9 its text changed | 1 its text changed |
| Questions answered, and how many would go | 390, 102 (26 %): 42 starts, 60 small debts | 49, 8 (16 %) |
| Panels answered, and how many would go | 263, 63 (24 %) | 38, 7 (18 %) |
| Panels less the stops it adds: after each one | 10 (4 %) | −1 |
| · when 2 wait | 42 (16 %) | 3 (8 %) |
| · without stopping | 63 (24 %) | 7 (18 %) |

What it says:

- **Handing over a list is worth it when it stops every 2 or more.** After each one, it changes a click before building for a look after it. That can
  be a better use of the person's time, but it does not save any.
- **Small debt needs the question at the end.** Of 63 answers about the low debt of those lists (60 debts), the person kept 30 open, which is what the rule does; gave 28 a
  slice that pays them; and closed 5. The rule alone would have left those 28 with nobody to pay them.
- **The rule for `reread` is hardly worth building.** Of 24 questions, 3 were not needed for any slice (4 if only the sections of `architecture.md`
  that name its components are compared). That document changes with almost every design change. An earlier count, 163 of 201, looked only at the
  blueprint, and was wrong as a promise. The owner
  left it out: it is asked as today.
- **20 of the 73 slices would ask something at their close**: 15 went over the size limit, 5 closed with failing tests in the suite, 2 left high debt, 1 added
  a dependency.

Not measured: whether one slice was built on another that was wrong, and what the person changed in the conversation before the panel.

## How it works inside

One file, `.sddpp/autonomy.yaml`, that only a person changes: what they prefer, and the lists (`DEL-001`). Without it, everything is as today. One
list at a time.

`ppc` decides what is covered, never the agent:

- **Start** a slice whose text is the one the person approved (a hash). If it changed, it leaves the list and is asked.
- **Low debt** proposed by that slice is written down as open. It always asks when it is about security, comes from an incident or a lesson, or a slice
  needs it. It never accepts, drops or schedules any.
- **At the close** it asks when the slice touched paths marked as sensitive, added dependencies, left the suite failing or proposed high debt.

**The stop** counts the slices being built plus the closed ones nobody has looked at, with screens or without. Skipping a look frees no place.

**Turning it off** needs no question, because it takes permission away. Nothing new starts. The slice under way stays approved, and asks everything again.

**Never handed over, in code:** deploy and rollback, design changes, additions, screens, the red tests of a strict slice, exceptions, accepting or
dropping debt, standards, tools, the pace, merging a pull request, and making or widening a list.

**Who decided stays clear.** A slice says `approved_by` with the person and `approved_under: DEL-001`. What a rule settled says `settled_by_rule`, and
no name.

### With several folders

One function answers for a single folder, for the chat of each folder and for the coordinator.

- It reads the main folder's file, as the pace does, so the branch of a slice cannot give itself permission, and stopping counts for all of them.
- Taking a place and approving happen under one lock, so two chats cannot go past the stop.
- The count adds every folder, and what is closed and not joined yet.
- What waits for the person comes once, in the one inbox, not in each chat.
- The limits stay: three slices at once, `--chats` and `--cost`.

### What AUT-01 does differently

- There is no `ppc settle`. `ppc next` names the next slice of the list and `ppc start` starts it if the list covers it, so the agent has nothing to choose.
- A slice planned as high risk never goes in a list: the person approves it alone, and chooses the cycle it follows.
- What is serious at a close (new dependencies, failing tests, console errors, debt of medium or high cost) stops the list instead of asking inside the close. The
  slice is closed, and nothing is built on it until the person looks.
- **Paths marked as sensitive are not there.** The design has no field that marks them. A slice that should not go this way is left out of the list.
- The hash of the text is checked when a slice starts. `ppc check-git` does not check that the list was on the main branch.
- With a pull request for each slice, it waits for the person to merge each one, so there is little to gain. The explanation says it.

### What AUT-02 does

- `ppc finish` writes the small debt of a slice of the list down as open, with `settled_by_rule` and no name. The agent writes the cost, so one that was
  higher, or about security, in any commit since the slice started is asked whatever it says now.
- `ppc ask small-debt` puts all of it in one question: leave it on the list, pay what a planned slice can pay, or decide one by one. Until then it waits in the
  inbox and holds nothing up, and no slice can pay it. While the list builds, nothing mentions it but the line of state.
- Paying it in a slice of the list changes the text of that slice, so the person is asked before it starts. The option says so.
- A person who wants to be asked about all debt turns it off: `ppc delegate --small-debt off`.

Checked on the history of the same two projects, over all their debt and not only that of a list: the rule would have written down 80 of the 105 entries that came from a slice. None
had its cost raised or became a matter of security later, and 5 were accepted or dropped in the end, which the question at the end still lets the person do. It is not a
proof: the cost is the agent's word, and a person had read each of those entries.

### What AUT-03 does

- `ppc start` in the folder of a slice reads the list of the main folder, and counts what is being built and what nobody looked at in every folder, joined or not.
  Starts go one at a time: a second chat waits for its turn, up to 20 seconds. A lock left by a program that died is taken over.
- "Stop" and "something is wrong" work from the chat of any slice. What lets more start (going on, another list) is answered in the main folder.
- A look at a slice that is not joined yet is recorded in its own folder. `ppc parallel run` commits it; elsewhere `ppc` says where to.
- `ppc parallel` offers the slices of the list first, and no more than the stop leaves room for. In the automatic pace, while a list is in force only its slices
  and the ones already approved are taken, so nothing else is asked. It does not launch a chat for a slice that could not start.
- The stop comes once in `ppc ask inbox --all`, when what was under way is joined, and the slices that wait for it are not asked one by one.
- `ppc parallel finish` refuses a branch that changes `.sddpp/autonomy.yaml`. With pull requests that is for whoever reviews.

## Status

| Id | What | Goes on if | State |
|---|---|---|---|
| AUT-00 | This page, the texts and the measurement | The owner approves the texts, and finds the saving worth it | done |
| AUT-01 | `ppc delegate` in one folder: explanation, question, line of state, stop, end, preferences and guard | It holds against an agent that tries to get round it, and in the pressure tests | built with tests, and tried in real sessions, also under pressure (2026-12-31) |
| AUT-02 | Low debt written down, and one question for all of it at the end | The replay finds none that should have been asked | built with tests; in a real session, a list wrote small debt down and asked about it at the stop (2026-12-31) |
| AUT-03 | Several folders: coordinator, lock and one count | Tests of two at once, and one trial with real chats at an agreed cost | built with tests, and one trial of two slices with real chats, one at a time (2026-12-31). Two real chats at once on a list: not tried |

**Left out:** rules that work outside a list, and slices that start without anybody having read them. The second needs tests the building agent cannot
see first.

## What must hold

- Without the file, `next`, `inbox`, `ask`, `validate` and `check-git` print the same bytes as before, on the example and on copies of real projects.
- Unless the person asked to be offered it, nothing mentions it except the help.
- When they did, the number of questions is the same.
- The guard refuses the agent when it writes the file, signs by hand, changes the text of a slice of the list or lowers the cost of a debt.
- The same case gives the same decisions in one folder and in three.

## Limits

- The agent writes the level of a debt. That is why the rule only writes it down and shows all of it at the end.
- "Without stopping" is no brake at all. The option says so.
- The chat words the explanation from what `ppc` gives, and may cut it short. The question has to be understood alone.
- The guard stops an agent that cooperates; it is not a security boundary ([enforcement](enforcement.md)).
