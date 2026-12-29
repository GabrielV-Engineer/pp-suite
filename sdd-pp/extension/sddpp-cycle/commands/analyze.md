---
description: "ANALYZE: read-only review of the design and the planned slices for what ppc validate cannot see: contradictions, vague criteria, drift"
---

## User input

```text
$ARGUMENTS
```

Optional: a slice id or a capability id to focus on. Empty means the whole project.

## What this step is

`ppc validate` checks the structure with rules: ids that exist, a slice for every capability, sizes. It cannot read meaning.
This step reads the design, the slices and the project rules **for meaning** and reports what does not fit. It is
**read-only**. It replaces Spec Kit's `analyze`, which compares a `spec.md`, `plan.md` and `tasks.md` this flow does not have.

## Rules

- **Practices.** Before you start, run `ppc practices --for check` and work the way it says: it prints how this project, or this
  person, wants each area done (the tests, the code, the screens), or pp-suite's default where nobody wrote one. It decides **how**
  the work is done. It does not remove what protects it: where it contradicts a rule of this skill, an approval, a locked test, the
  test policy, the cycle or the budget, keep the rule, follow the rest, and say so in one line. A practice marked personal is for you
  to follow: never copy its text into the repository, a commit or an audit.
- **Read-only.** Never edit, create or delete a file, never run `ppc approve-*`, `ppc decide-*` or `ppc change-request`
  on your own. You report; the person decides.
- Do not repeat what the rules already check. Run `ppc validate .` first and quote its result in one line; if it has errors,
  say the review is unreliable until they are fixed.
- Cite evidence for every finding: the file and the quoted words. Never report a problem you cannot quote. Never invent a
  missing section; if something is absent, say it is absent.
- Be economical: at most 40 findings, the most serious first; summarize the rest.

## Steps

1. Run `ppc validate .` and `ppc overview`. Read `.architect/blueprint.yaml`, `.architect/architecture.md`, the decisions,
   `.architect/additions.yaml` if present, the project rules block in `CLAUDE.md`, and every slice in the focus.
2. Look for what the review practice lists, in its order (see **Practices**), and in any case for whatever contradicts a non-goal or a
   decision in force.
3. Assign each finding a severity: **CRITICAL** (contradicts a non-goal or a decision in force), **HIGH** (a criterion that
   cannot be tested, a capability part nobody verifies), **MEDIUM** (drift, an out-of-scope line that does not hold),
   **LOW** (wording).
4. Report a table: id (A1, A2, ...), category, severity, where (file and quote), what is wrong, and the suggested action:
   fix a planned slice, run `/pp-check clarify`, or open a change request for the design.
5. End with the counts by severity and the one next step you recommend. If there is nothing to report, say so and give
   what you checked.
