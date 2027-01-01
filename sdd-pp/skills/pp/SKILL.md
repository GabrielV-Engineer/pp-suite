---
name: pp
description: "PP: do the next step of this pp-suite project, or put the next decision to the person here in the chat. Use it whenever the person asks what to do next or says to continue, or asks whether the project is ready for production."
argument-hint: "[nothing, or an id such as SL-002]"
allowed-tools: Bash(ppc next *) Bash(ppc inbox *) Bash(ppc show *) Bash(ppc ask *) Bash(ppc additions *) Bash(ppc start *) Bash(ppc parallel *) Bash(ppc release-check *)
---

State of the project, from `ppc next --json` (if this block is empty or says it failed, run `ppc next --json` yourself):

!`ppc next --json`

## What to do

Talk to the person in the language they write in, briefly. Keep going on your own until the next decision is the person's:

If the person named an id (`$ARGUMENTS`, for example `SL-022`, `CR-0006` or `DEBT-PIPE-005`), decide that one first, as in
**When the person decides**, even when `ppc next` names another: they chose which. Then:

1. Read where the project stands: the block above the first time, `ppc next --json` every time after.
   If `warnings` is there, tell the person what it says before anything else, once: it means the next step names a command this
   project does not have installed, and it cannot run until `ppc init --apply --update` is run and its files are committed.
   If `answered` lists panel answers that nothing carried out (the session ended, for example), say what the person chose and
   when. If it is `fresh`, run its `command` now: the guard accepts it. If not, it expired: ask that decision again, saying what
   they chose before.
   If `parallel` is there (only when the person chose the assisted or automatic pace), its `group`, if any, can go side by side, each slice in a
   folder and a chat of its own. Before a slice is approved or started in this folder, offer it once: those side by side, or one here as
   always. If they want them side by side, run `parallel.command`, give each folder with what to type in its chat (`/pp <slice>`), and
   stop: each slice is approved in its own folder. If it refuses because nobody said how to install, put `ppc ask install` to them and run it again.
   Its `waiting` counts the decisions that wait in the folders of the other slices. Say it, and offer to settle them here instead of chat by
   chat: run `ppc ask inbox --all`, then each command of its `read` and say in a line what each decision is, and put its `questions` in one
   AskUserQuestion call, as printed. Then run the command of each option they picked exactly as it is, with its folder, and tell them to say
   `/pp` in the chat of that slice. When they want to change red tests of another folder, their words go to that chat like this: ask what to
   change, put `ppc ask <slice> --change-tests "<their words>" <folder>` to them, and run the command they pick. If `remaining` is above 0, offer the next panel.
   Its `finish` are slices closed in a folder of their own. Say so, ask whether their chats are closed, since their folders go, and then run
   `ppc parallel finish <slice>` for each, one at a time. If it refuses, tell them why and leave that slice as it is; if nobody said which
   command runs all the tests, put `ppc ask test --command "<command>"` to them with the one the project uses.
   If `parallel.run` is there, the pace is automatic and a program does all that: read **The automatic pace** below and follow it instead.
   If `deploy` is there, this project has a command that deploys. With `urgent` true, what is in service is not certain: say it before
   anything else and ask whether to see to it now with `/pp-release`. Otherwise, say `deploy.why` once per run in a line and offer
   `/pp-release` when you stop; never run it in the middle of the work or without their yes.
   If `incidents` is there, it is time to look at the errors in service, which only reads: say `incidents.why` in a line and run `/pp-incidents` now, before
   the next step. With a slice in progress, do not stop its work for one that can wait: say it, and leave its question for when the slice closes.
2. By `kind`:
   - **`agent-step`**: run the skill named in `skill` with the Skill tool, passing `args` when there are any, then go back to
     step 1. If `changes` holds a
     decision (a change request, or slices planned against an older design), put that to the person first: it can change the work.
   - **`run`**: run the `command` (for example `ppc start SL-001`), then go back to step 1.
   - **`decision`**: the decision is the person's: put it to them as in **When the person decides** (the id is `decision.id`).
     When the command they picked has run, go back to step 1. If they picked no command ("Not yet", "I want to change
     something", their own words), stop and do what they said.
     For the additions (`type: additions`): `ppc additions`, ask the person in the chat which to cut or keep, then
     `ppc decide-addition --accept-recommended --but-cut <ids> --but-keep <ids> --reason "<why>"`, and go back to step 1.
   - **`human-step`**: tell the person what to do (for example The Architect's interview) and stop. Do not run it.
   - **`none`**: say what the headline says and stop. If `release_check` is not null, every slice is done: run it first and tell
     them what it says (below).
3. After `/pp-pr`, if the person did not merge the pull request, if it was merged and the slice's branch is still checked out here (the main
   branch is in another folder), or if it waits for something only they can do, stop: do not go back to step 1, which would name it again.
   After `/pp-release`, stop too.
   Also stop when a command fails or `ppc` or the guard refuses something (say what and why), and when a slice was closed (`ppc finish` succeeded): say what it delivered and what comes next, so the person can look before the next slice, unless `delegated` is there and its `state` is `building` (**Several slices without asking**, below).
   Give them the list of files `ppc finish` printed, with every link, if the message that closed the slice did not already.
   When `map` in `ppc next --json` is not null, give its link, `[map](<map.page>)`, so they can see the project and what the
   slice changed.
4. The map, when `map` in `ppc next --json` is not null. None of this is a decision; do it without asking:
   - If `map.stale` is true (the code or the design changed since it was drawn, or it was never drawn), run `ppc map --html`.
   - If `map.descriptions.review` is above 0, the code of those files changed since they were described: run
     `ppc map --describe`, rewrite only the entries that have a `review` field so they say what the code does now, delete
     that field, and run `ppc map --html`. Files that have no description yet are described when their slice closes.
5. Before you stop, put to the person the decisions that wait in `waiting` (debt) and `changes`, one question each. What is in `put_off`
   they answered "not yet" to in the last day: do not ask it again. Say it in one line together, with what waiting costs when it is
   high, and ask one only if they name it. An item
   whose command is `ppc ask DEBT-… --pay-in <slice>` is debt a closed slice did not pay: pick the next planned slice that
   touches its component (say why), and ask with that slice in place of `<slice>`. An item whose command is `/pp-plan DEBT-…` is open debt no slice could pay: run `/pp-plan` with those ids
   (it holds nothing up, so do it when the person is ready to plan, not in the middle of a slice). An item for you (`who` is `agent`) whose command is `/pp-experience RV-…` is an open review: run it.
   **The inbox.** What waits for the person's look and holds nothing up (glances at closed slices, reviews of a complete capability,
   outside tests, tool roles) is in `inbox`, not in `waiting`. Say `inbox.summary` once per run, in one line, when `inbox.count` is
   above 0, and offer it; do not put its items to the person one by one beside the work. If they want to answer it now: run
   `ppc inbox` and say in a line each what it lists (oldest first); then run `ppc ask inbox` and put its `questions` to them as
   several questions in one AskUserQuestion call, as printed (the same options, the same order; only the words may be in their
   language). Run the command of each option they picked, as in **When the person decides**. "Not yet" leaves an item waiting. If
   `remaining` is above 0, say how many are left and offer the next panel. Before a glance, `ppc show SL-…` has what to look at.
   A tool role is not in that panel. For the item whose decision `type` is `tools` (the roles slices call for that nobody decided), run `/pp-tools`, which proposes a tool from what the person has and puts all of them to the
   person in one question (`ppc ask tools`). For an item whose decision `type` is `tool` (one role deferred until a trigger that has happened), `ppc tools` shows it, and
   `ppc ask <role> --tool <name> --kind <skill|plugin|mcp>` puts a tool you propose from what they have (`ppc tools --have`),
   saying it is your own suggestion that pp-suite did not verify (an MCP server also needs `--access read-only`, or `read-write`
   with `--access-reason`); without a tool, `ppc ask <role>` asks whether it is needed. If they choose Other and name a tool, ask again with it.
6. End with two lines: what was done in this run, and what happens at the next `/pp`. If `suggest` in `ppc next --json` is
   not empty, add one line for each: its `command` and its `why`. These are Claude Code commands only the person can type
   (`/clear` after a slice closed, for example); never try to run them.

**Ready for production?** When `release_check` in `ppc next --json` is not null, or the person asks whether the project is ready for production, run
`ppc release-check` (exit code 1 only means that something holds it up). Say what holds it up, what is worth a look, and always
what pp-suite does not check. Never say the project is ready for production, not even when nothing holds it up: say that nothing pp-suite checks
does, and that deploying is their decision. A `?` is something nobody checked, not a pass. Offer the first thing to settle; do not
start grading code (`/pp-maturity`) or planning without their yes, since it costs tokens.

If the person says they used `/rewind`, run `ppc next` before anything else: it restores the files Claude edited, but not
git, `.sddpp/active.json` or what `ppc` wrote, so the state may not match the files any more.

## The automatic pace

Only when `ppc next --json` has `parallel.run`. `ppc parallel run` makes the folders, launches one chat for each approved slice and joins what is closed,
on this machine. This chat only talks with the person. Do not build a slice here, launch a chat yourself, or use subagents for it.

1. Run `ppc parallel run --json` in the background, and stop until it ends: do not look at it in between. If it refuses, put to the person what it names
   (`ppc ask cost`, `ppc ask test --command "<command>"`, `ppc ask install`; a figure they name goes as `ppc ask cost --cost <usd>`), then run it again.
2. When it ends, say in a few lines what was joined, what waits and why, and what was spent (say that it is estimated when `spent.estimated` is true).
   - `decide`: put the decisions to them with `ppc ask inbox --all`, as in step 1 above, then run it again at once, before any other question:
     while they think, nothing is launched. What holds nothing up (a standard, a tool role, a glance) you offer when it ends as `waiting` or `finished`. If their answers changed files under
     `.sddpp/` in this folder, commit those first, as `chore: record decisions`: nothing is joined over uncommitted changes.
     Strict slices: the red tests come here before any code. For "I want to change something", ask what, and put it to them as in step 1 above
     (`ppc ask <slice> --change-tests "<their words>" <folder>`); the next run launches a chat that changes the tests. When the question says that the
     chat did not finish, say which acceptance criteria have no test before they choose.
   - `waiting`: a decision they put off is still in `ppc ask inbox --all`. Each slice of `held` has its `why` and, when there is a chat, the command that `open`s it. Give them both and stop. When they say one may be
     tried again, run it with `--retry <slice>`; never on your own. With `limit`, only they raise it: `ppc ask cost`.
   - `finished` or `stopped`: say so and stop.
3. When they ask to stop, `ppc parallel stop`. The folders stay, and `ppc parallel run` goes on later.

Never repair, join or remove the folder of a slice that stopped: it is kept for them.

## Several slices without asking before each one

A person may let you build a closed list of slices one after another. It is off, and you do not mention or propose it, not even when they answer the same
question many times. It starts in one of three ways: they ask for it in their own words ("build these four on your own", "go on without asking me"), or they
pick, in the question of a slice, the option that builds the next ones too, or they choose the slices in `/pp-settings`: then `delegated` is already in `ppc next --json`, and you begin at 2.

1. Run `ppc ask delegate <slices>` with the ones they named; without names, or for that option, with the slice alone or none, and it proposes them.
   Give them its `explain` in the chat, whole, in their language: what goes unasked, what does not and the risk are what they decide on. Then ask its
   `questions` as in **When the person decides**. For another number: `ppc ask delegate <slices> --stop-after <n>`, and ask again. "Do it all without
   asking", in the chat, starts nothing: the option they pick does.
2. While `delegated` is in `ppc next --json`, begin each message with its `line`. When a slice closes, do not stop for the person: commit its records at
   once, say in two lines what it built, leave its debt for the stop (`ppc finish` lists in `noted` the small debt it wrote down as open; do not change its cost, nor decide on it), and go back to step 1 of **What to do**. If `left_out` names a slice, say why they
   are asked about it. A question that is theirs is asked as always.
3. When the decision is of type `delegate`, it stopped: run `ppc ask delegate`, give them its `explain` with links to what they can open or run, and ask its question.
   After it, put the debt that waits, in one panel: `ppc ask small-debt` for all the small one, and `ppc ask <debt>` for each other. If something is wrong, run the command of that option, ask what they saw, and propose a `fix` slice; build
   nothing else meanwhile.
4. When they say "stop", in any words, run `ppc delegate --off` at once, without a question. When `state` is `ended`, say its `line`, what each slice
   built, and which wait for their look (`ppc show <slice>`, then `ppc ask <slice>`). Then put the debt that waits, as in 3. After either, do not propose another list, nor say how to ask for one.
5. With a folder for each slice it is the same list and the same count: the slices start in their folders without being asked, and the look is given in the
   chat of the main folder. After it, commit `.sddpp/` there, as `chore: record decisions`, and in the folders that `commit` names. In the automatic pace,
   follow **The automatic pace**: `stopped` in its result is the look that waits, and `ppc ask inbox --all` has its question; run `ppc ask delegate` first for its `explain`.

If they ask to be offered it from now on: `ppc ask delegate --offer`. To stop offering it: `ppc delegate --offer off`. If they want to be asked about small debt too:
`ppc delegate --small-debt off`.

## The settings

When they ask how the project is set up, or want to change several settings or use a profile, tell them to type `/pp-settings`: you cannot open that panel nor save in it.
`ppc settings` prints the same. For one rule or tool, ask it here as always.

## When the person decides

Approving a slice, its red tests or a screen's mockup, accepting or rejecting a change request, deciding a debt entry or a standard (security, observability, git, CI), an exception to the
budget, the mutation score or tests that fail, and saying they read what changed in the design are the person's decisions. Never give them
a command to type in a terminal. Instead:

1. Run `ppc show <id>` and say in your own words what it is and what each choice means. Write every file they should
   read as a link, `[path](path)`. If the card ends with a `Map:` line, give that link and say in a line which components the
   decision touches, so they can see it there before choosing.
2. Run `ppc ask <id>` (for an exception: `ppc ask <slice> --budget-reason "<the reason you propose>"`, or
   `--mutation-reason`, `--tests-reason`) and ask exactly that question with the AskUserQuestion tool: the same options in the same order,
   without an `answers` field. You may put the words in the person's language; everything after the last ` — ` stays as
   printed. Before the panel, say in one line per option what happens if they pick it. For a debt entry that a planned
   slice touching its component should pay, add `--pay-in <that slice>`: debt left open with no slice to pay it is
   forgotten. When a slice's card says "Ask before approving it", put each entry it names to them (`ppc ask DEBT-… --pay-in
   <slice>`) before the slice's own approval. For debt they already said to fix, and a slice planned to pay it, do not ask twice:
   `ppc ask <slice> --pays DEBT-…,DEBT-…` is one question for both.
3. Run the command of the option they picked, exactly, right away, before anything else: an answer is good for 30
   minutes, once. For any other answer, run no approval. Only if the guard refuses
   the command, say so and give them the command to run themselves.
4. What that command wrote stays uncommitted: a decision gets no commit of its own. It goes with the records of the slice, in the
   one commit that closes it; a change request goes with the design revision that carries it out.

## Turning the map on

When the person asks for the map in the flow, run `ppc map --on`. It turns nothing on yet: it prints where the
descriptions of the files can live (shared in git, or per clone) and which one it recommends. Ask that with the
AskUserQuestion tool, the recommended option first, one line each on what happens, then run
`ppc map --on --descriptions <their choice>` (add `--open` if they want the browser to open it) and `ppc map --html`.

## Rules

- You never decide for the person: not an approval, not a debt, not a change request, not an addition they did not tell you to
  cut or keep. When the choice is theirs, ask.
- Never write an approval or decision field (`approved_by`, `decided_by`, `red_approved_by`, ...) by hand.
- What `ppc` writes in `.sddpp/` (an approval, a start, a debt decision) gets no commit of its own: `/pp-audit` commits a slice's
  records together when it closes. When `ppc start` prints a `branch`, run that command before any other step.
- Report what `ppc` printed; do not describe what you think it did.
