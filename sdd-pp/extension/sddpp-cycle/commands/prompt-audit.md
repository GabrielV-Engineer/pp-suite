---
description: "PROMPT AUDIT: check the project's own instructions to Claude (CLAUDE.md, its skills and agents) for patterns written for older models, and change only what the person approves"
---

## User input

```text
$ARGUMENTS
```

Optional: the files or folders to audit. Empty means all of the person's own instruction files listed below.

## What this step is

Instructions written for an older model can make a newer one worse: rules in capitals it now over-applies, "always ask first"
lines that stop it on every step, examples it copies too literally. Claude Code's `/claude-api prompt-audit` finds those patterns.
This step runs it on the project's own instructions and puts each proposed change to the person. Run it when the person asks, or
after updating Claude Code to a new model.

## Rules

- **Only the person's own files.** Audit `CLAUDE.md` (and `CLAUDE.local.md` or a `CLAUDE.md` in a subfolder, if there is one),
  `.claude/skills/`, `.claude/agents/` and `.claude/commands/`. Leave out what pp-suite writes, since `ppc` writes it again and an
  edit there is lost: the block of `CLAUDE.md` between `<!-- pp-suite:begin` and `<!-- pp-suite:end -->`, and the skills named
  `pp`, `pp-*` and `speckit-*`. A finding there goes in your report as pp-suite's to fix, with the file and the line.
- **Never edit a file the person did not approve a change to,** and never change code, tests, slices, `.sddpp/` or the design.
- Every finding quotes the line it is about, with file:line, and says what the newer model does with it.

## Steps

1. List the files the rules above allow, and say in one line which ones you leave out and why.
2. Invoke the skill `claude-api` with the arguments `prompt-audit <the files>` through the Skill tool. If it is not available in
   this session, say so and stop: do not audit by hand in its place.
3. Report a table: id (P1, P2, ...), file:line, the pattern found, and the change it proposes (the old and the new line).
4. Ask the person which changes to make with the AskUserQuestion tool, in one question with one option per change (several may
   be chosen). Make exactly those, and nothing else.
5. End with what changed, what the person left as it was, and the findings in pp-suite's own files.
