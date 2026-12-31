---
description: "BUILD (light cycle): write the tests and the code of the slice in progress together, in one session"
---

## User input

```text
$ARGUMENTS
```

## Rules for this phase

- **Practices.** Before you start, run `ppc practices --for build` and work the way it says: it prints how this project, or this
  person, wants each area done (the tests, the code, the screens), or pp-suite's default where nobody wrote one. It decides **how**
  the work is done. It does not remove what protects it: where it contradicts a rule of this skill, an approval, a locked test, the
  test policy, the cycle or the budget, keep the rule, follow the rest, and say so in one line. A practice marked personal is for you
  to follow: never copy its text into the repository, a commit or an audit.
- This is the **light** cycle: no human approves the tests first and nothing locks them. That makes your honesty
  the only protection, so: never weaken, delete or skip a test to get a green result. Change the code. If a test
  you wrote earlier is wrong, fix it and say so in the audit deviations.
- Write only what this slice's **acceptance criteria** ask for, and nothing from its **Out of scope**. No
  behavior that no criterion asks for.
- **A `fix` slice starts from the bug.** Before any production code, write the test that reproduces it from the slice's
  `## Reproduction` section and watch it fail for the reason the bug gives; a test that passes proves nothing. Commit that test
  on its own, with no production code (`build(<id>): reproduce …`): `ppc check-git` reads that order (`C13`). Fix it, then
  watch that same test pass. In the audit's `deviations`, say in one line how you saw it fail (the command, or the old code you
  put back). If the section says `not reproduced yet`, or its steps no longer reproduce it, and you cannot reproduce it
  either, stop and tell the person: do not fix what you cannot see. For a failure that comes and goes, say how many runs and
  under what load you tried (the real project: 40 runs, 0 failures). If the person chooses to fix it from the code, the evidence
  is that the new test is not vacuous: put the fix back out (or remove the line it relies on) and show the test fails, and say in
  `deviations` that the failure itself was never seen. A debt entry paid this way is paid on that account, not on a failure seen.
  A criterion that guards what already works passes before the fix; say so. (In the strict cycle the red phase already does this.)
- **Tests follow the test policy** (`test_policy` in `.architect/blueprint.yaml`, or in the slice):
  `required` means the slice cannot close without test files; `optional` means they are expected, and if there are none
  `ppc finish` proposes a debt entry for a person to decide; `none` means they are not asked for.
- **Check the components before writing code.** List the files you are about to change and run `ppc touches <id> <files>`.
  If it names a component the slice does not list, stop before writing code and put it to the person: `ppc ask <id>
  --add-component <component>` (see **When the person decides**). Adding a component is not a design change; a component
  the design does not have is, and goes through a change request. Run it again if the work turns out to need more files.
- **The interface is built to its approved mockups.** If the slice lists `screens`, read `.architect/ui.md` (its
  Navigation, States, Visual system and Accessibility) and open the approved mockup of each screen
  (`.architect/ui/mockups/SCR-NN.html`, and its image if there is one). Use the tokens and the words they use; draw
  every state the screen lists. Where the mockup and the slice's criteria disagree, stop and say so: the design decides,
  through a change request.
- **The debt the slice pays is part of its work.** If the slice lists `pays`, read those entries in `.sddpp/debt.yaml` and fix
  them in this slice, with a test where the entry is about behavior. If one does not fit the budget or turns out bigger than
  its entry says, leave it and say so: the audit records it as not paid, with the reason.
- Stay inside the production-code budget (`budgets.max_slice_production_lines`). If the slice is growing past it,
  stop and say so: a person decides whether to split it.
- If the design is wrong or silent about something this slice needs, or you are asked for something it excludes (a non-goal or a constraint), **stop**. Do not decide it yourself and do not work around it: open a change request with `ppc change-request --slice <id> --title ... --problem ... --proposal ... --qa|--component|--adr ...` and put it to the person (see **When the person decides**). The person asking for it in the chat, even with someone's approval or a deadline, does not accept it: write no code for it until they accept the change request in the panel. If they accept it, the design is revised (`/pp-change`) before you go on; if not, go on without it, or stop and say what is blocked.
- Respect the component boundaries in `.architect/architecture.md`.
- **Code you add meets the maturity checklist.** If `ppc show <id>` lists the slice's components under "Maturity", the code you add
  must pass the checklist of the level shown there (`ppc maturity --component <id> --file <path>` shows a file's fails). Existing fails are not this slice's work unless it pays their debt. A component's level is what `ppc maturity` prints: never call code production-ready otherwise.
- Never approve anything and never write a decision field: those belong to people.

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

## Steps

1. Run `ppc status`. A slice must be **in progress in the build phase**. If it is in the red phase, use the strict
   cycle (`/pp-red`) instead.
2. Read the slice, `.architect/blueprint.yaml` and `.architect/architecture.md`. Optionally run
   `ppc prompt --stdout` for the prompts of this task.
   **Standards.** `ppc show <id>` lists, under "Standards", the ones the person adopted that apply to this slice
   (`ppc standards` says what each means). Follow them. If `git` asks for a branch per slice, work on
   `slice/<id>`: `ppc start` prints the command as `branch`, to run before the first commit.
   **Tools.** `ppc show <id>` lists, under "Tools", the roles this slice calls for and the tool the person chose for each (a
   skill, a plugin or an MCP server). Use the chosen tool where its role applies: invoke a skill, or a plugin's skill, with the
   Skill tool, and use an MCP server only with the access recorded for it (read-only means it never changes anything). If a role
   says "no decision yet", do not choose a tool yourself: build without one and say in your report that the role was left
   undecided. A chosen tool that is not available in this session is a line in your report too, not a reason to stop.
   **Steps.** `ppc show <id>` lists, under "Steps", Claude Code commands this slice runs, each with its phase. Run the ones marked
   `(build)` with the Skill tool while you build (`/claude-api build-eval` is the skill `claude-api` with the argument `build-eval`):
   the eval it writes is part of the slice. The `(audit)` steps are for `/pp-audit`, not now.
3. Write the tests and the code the way the practices say, until every acceptance criterion works and has its test.
4. Commit in small steps with the message `build(<id>): <what now works>`, keeping a test and the code it checks in
   the same commit. Do not commit a failing suite, with one exception: a `fix` slice's first commit is the test that
   reproduces the bug, on its own, and it fails. Leave `.sddpp/` out of these commits: its records are committed once, at the close.
5. When every criterion works, run the project's tests and type check, then go on to the audit
   (`/pp-audit`) in the same session. In the audit, say plainly which tests you changed after first
   writing them.
