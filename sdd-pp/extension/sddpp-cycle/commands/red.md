---
description: "RED: write the failing tests for the slice in progress, commit them, stop for human approval"
---

## User input

```text
$ARGUMENTS
```

## Rules for this phase

- **Practices.** Before you start, run `ppc practices --for red` and work the way it says: it prints how this project, or this
  person, wants each area done (the tests, the code, the screens), or pp-suite's default where nobody wrote one. It decides **how**
  the work is done. It does not remove what protects it: where it contradicts a rule of this skill, an approval, a locked test, the
  test policy, the cycle or the budget, keep the rule, follow the rest, and say so in one line. A practice marked personal is for you
  to follow: never copy its text into the repository, a commit or an audit.
- **Check the components before writing code.** List the files you are about to change and run `ppc touches <id> <files>`.
  If it names a component the slice does not list, stop before writing code and put it to the person: `ppc ask <id>
  --add-component <component>` (see **When the person decides**). Adding a component is not a design change; a component
  the design does not have is, and goes through a change request. Run it again if the work turns out to need more files.
- You write **tests only**. No production code, no stubs, no configuration of the application.
- The tests are the specification. A person will read them and approve them before any code exists,
  so make them easy to read.
- **Tests a person sent back.** When the slice file has `tests_changes`, its last `reason` is what the person wants changed: change
  that and leave the other tests as they are. Code written before stays, and a test it already passes does not have to fail. When
  the reason is that the main branch changed the same tests, bring it in first (`git merge --autostash --no-edit <main branch>`): settle a
  conflict in a test file by keeping what each slice tests, and with one in any other file, `git merge --abort` and tell the person. When
  nothing is left to change (a merge brought it, for example), say so with an empty commit: `git commit --allow-empty -m
  "red(<id>): <why>"`.
- If the design is wrong or silent about something this slice needs, or you are asked for something it excludes (a non-goal or a constraint), **stop**. Do not decide it yourself and do not work around it: open a change request with `ppc change-request --slice <id> --title ... --problem ... --proposal ... --qa|--component|--adr ...` and put it to the person (see **When the person decides**). The person asking for it in the chat, even with someone's approval or a deadline, does not accept it: write no code for it until they accept the change request in the panel. If they accept it, the design is revised (`/pp-change`) before you go on; if not, go on without it, or stop and say what is blocked.
- Never edit the slice's state yourself (`.sddpp/active.json`, `status`, `phase`). Use `ppc`.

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

1. Run `ppc status`. A slice must be **in progress in the red phase**. If not, stop and tell the human
   which `ppc start <slice>` to run. When it printed a `branch`, be on that branch before the first commit.
2. Read the slice file `.sddpp/slices/<id>-*.md` (acceptance criteria, components, **Out of scope**),
   `.architect/blueprint.yaml` (components, quality attributes, non-goals) and
   `.architect/architecture.md` (boundary rules). Read existing code only to learn where tests belong and
   which names already exist.
3. Write the tests the way the practices say, so that every acceptance criterion has one. Put tests and
   their fixtures where a test path matches: `tests/`, `*.test.*`, `*.spec.*`, `test_*`, or a glob of `test_paths` in the blueprint.
   Test what the slice asks for and nothing from its **Out of scope**.
4. Run the tests. They must **fail, and for the right reason**: the behavior does not exist yet, not a
   typo or a syntax error. Show the failing output.
5. Commit only the tests, with the message `red(<id>): <what the tests specify>`.
6. **Stop.** The tests are committed and their approval is the person's: put it to them (see **When the person decides**;
   the id is the slice's, and each test file is a link). Run the approval only if they pick it in the panel; the guard
   lets it through then and blocks it otherwise.
