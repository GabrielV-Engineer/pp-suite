---
description: "Runtime event handler: lock test files during the green phase"
scripts:
  py: scripts/python/guard.py
---

# SDD.PP guard

This is a runtime event, not a prompt: only the `scripts` entry above runs. It reads the agent's
PreToolUse payload on stdin and exits 2, with a reason on stderr, to block the tool call.

The test lock is active while `.sddpp/active.json` reports `"phase": "green"` or `"refactor"`. If that file
exists but cannot be read, test files stay locked. Independently of the phase, a human-only `ppc` command
(`approve*`, `change-tests`, `decide*` but `decide-addition`, `reread`, `glance`, `review`, `outside`, `widen`, `allow-secret`, and `finish` with
`--budget-reason`, `--mutation-reason` or `--tests-reason`) runs only after the person picked it in the question panel, and the
agent cannot write a field that records a human decision (the list is `DECISION_FIELD` in the script), the
person's choice of tools (`.sddpp/tools.yaml`), the files that say what the scanners leave out, or the recorder's files. What each rule covers, and what it does
not, is in `docs/enforcement.md`.
