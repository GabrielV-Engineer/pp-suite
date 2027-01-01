#!/usr/bin/env python3
"""SDD.PP guard: while the active slice is in the GREEN or REFACTOR phase, test files are read-only,
and approvals and exceptions can only be given by a human.

Runs as a Claude Code PreToolUse hook (registered by Spec Kit from extension.yml).
Exit 0 allows the tool call. Exit 2 blocks it and feeds stderr back to the model. For an approval, in the permission modes where
that was tested (ASKABLE_MODES), the hook answers "ask" instead: Claude Code shows the exact command to the person, who decides.

Standard library only, on purpose: it must run anywhere the agent runs.

This is a guard rail, not a security boundary. It stops an agent that cooperates; it does not stop
one that looks for a way around (see docs/spike-findings.md). CI is the real check.
"""
import hashlib
import json
import os
import re
import shlex
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # also under `python -I`, which leaves the script's folder out
sys.dont_write_bytecode = True  # the hooks run inside the project: leave no __pycache__ there
import ledger  # noqa: E402

FILE_TOOLS = {"Edit", "Write", "MultiEdit", "NotebookEdit"}

# Returned in place of an exit code when the person should be asked instead of the call being blocked.
ASK = "ask"
# Tried with the real Claude Code on 2026-10-30: in `default` and `acceptEdits` (docs/ask-spike.md, non-interactive) and in `auto`
# (docs/ask-panel-probe.md, the VS Code extension, seen by a person) a hook answer of "ask" kept the command from running until the
# person answered, even with `Bash` allowed by the skill. For any other mode, or none, an approval stays blocked: nothing says what
# "ask" does there.
ASKABLE_MODES = {"default", "acceptEdits", "auto"}

# Tests are locked in both phases, so refactoring cannot be used to weaken them.
LOCKED_PHASES = {"green", "refactor"}

# `ppc approve-red`, `node .../ppc.mjs approve-slice`, ...: the human gate, never the agent's to pass.
# `ppc decide-addition` is not in it: the owner decided (2026-10-30) that telling the assistant in the conversation what to cut or
# keep is permission enough. Writing the decision into additions.yaml by hand stays blocked (DECISION_FIELD, CONTRACT_DIR).
APPROVAL = re.compile(
    r"\bppc(\.mjs)?\s+(approve|change-tests|reread|glance|review|outside|widen|deploy|rollback|allow-secret|decide(?!-addition))"
    # `ppc finish ... --budget-reason ...` records an exception to a rule: that is a decision too
    # `ppc pace` reads the pace of the parallel work, and with anything after it but `--json` and a redirection, it changes it
    r"|\bppc(\.mjs)?\s+pace\b(?!(\s+--(json|help))?(\s*\d?>(&\d|\s*[\w./-]+))*[ \t]*($|[;&|\n)`]))"
    # `ppc delegate` hands slices over to start without being asked. Reading it, and what only takes permission away, are free
    r"|\bppc(\.mjs)?\s+delegate\b(?!(\s+--(json|help|off|hold|pause|(offer|small-debt)\s+off))?(\s*\d?>(&\d|\s*[\w./-]+))*[ \t]*($|[;&|\n)`]))"
    # `ppc settings --apply` saves what a person chose in the panel of `/pp-settings`; `--try` runs a command that they wrote there.
    # Reading the settings and previewing a change are free
    r"""|\bppc(\.mjs)?\s+settings\b(?:[^;&|\n'"\\]|\\\s*\n|\\.|'[^']*'|"(?:[^"\\]|\\.)*")*?\s--(apply|try)\b"""
    r"|\bppc(\.mjs)?\s+finish\b[^\n]*--(budget|mutation|tests)-reason",
    re.IGNORECASE,
)

NAMED = re.compile(r"^[A-Z]+-[\w-]+$")  # SL-003, DEBT-BE-001, SCR-02: an id, and not a folder

# A script that carries the text `ppc reread` may also run it, so it is stopped like the command; this says how to write the text.
ONLY_TEXT = "(If the command only writes text that names one, the agent writes that text with the Write tool instead.)"

# What keeps the hooks running: Claude Code's settings (where the hooks are registered, and where `disableAllHooks` would turn every one
# off), at the project's level or the user's, and the scripts `ppc init` installs. While a slice is in progress they are the person's alone;
# between slices the person may change them through the assistant (docs/enforcement.md, R5).
HOOK_SETTINGS = re.compile(r"(^|/)\.claude/settings(\.local)?\.json$")
HOOK_SCRIPTS = re.compile(r"(^|/)\.specify/extensions/sddpp-[\w-]+/")
HOOK_SETTINGS_IN_COMMAND = re.compile(r"\.claude/settings(\.local)?\.json|\.specify/extensions/sddpp-")

# The panel of `/pp-settings`, which `ppc init` puts in the project. What it runs is not a tool call, so this guard does not see it, and Claude Code
# loads it again when its files change: an agent that edits it could save settings as if a person had. So it is never the agent's to write, with a
# slice in progress or without one. It is a barrier and not a security boundary (docs/settings-plan.md).
PANEL = re.compile(r"\.claude/skills/pp-settings(?![\w.-])")

# The design (`.architect/`) is read-only for a build (docs/enforcement.md, R1). While a slice is in progress the agent may write it only
# to carry out a change request a person accepted (`status: accepted` with its `decided_by`; R2 keeps the agent from writing either), or,
# for the interface alone, to redraw the mockups an applied request asked for (`redraw_before` in ui.md). Before and between slices the
# design phases write it freely. `ppc app-check` names the command that opens the real app without the agent touching the design.
DESIGN = ".architect/"
INTERFACE = re.compile(r"\.architect/ui(\.md|/)")
DESIGN_IN_COMMAND = re.compile(r"\.architect/[^\s'\";&|<>)]*")
ACCEPTED = re.compile(r"^status\s*:\s*[\"']?accepted[\"']?\s*$", re.MULTILINE)
DECIDED = re.compile(r"^decided_by\s*:\s*\S", re.MULTILINE)
REDRAW = re.compile(r"^\s*redraw_before\s*:\s*\S", re.MULTILINE)

# A command that loads `ppc`'s own code (`node -e "import('…/tools/ppc/src/lifecycle.mjs')…"`) runs an approval or a decision without the
# `ppc approve…` command line that APPROVAL looks for. Reading that code, and running `ppc` itself, stay free.
PPC_CODE = re.compile(r"tools/ppc\b|\bppc/src/")
# Printing one of its pages (`sed -n 1,60p …/tools/ppc/vendor/…/guide.md`) loads nothing, whatever the rest of the command line imports. Only
# that whole command is set aside, with a literal path to a `.md` file and nothing after it but `head` or `tail`.
READS_A_PAGE = re.compile(
    r"(?:(?<=[;&\n])|^)[ \t]*(?:cat|head|tail|sed[ \t]+-n[ \t]+['\"]?[\d,$]+p['\"]?)(?:[ \t]+-(?:n[ \t]*)?\d+)?[ \t]+[\w./~-]+\.md"
    r"(?:[ \t]*\|[ \t]*(?:head|tail)(?:[ \t]+-(?:n[ \t]*)?\d+)?)?[ \t]*(?=$|[;\n]|&&)")
LOADS_CODE = re.compile(r"\bimport\s*\(|\bimport\s+[{*\w]|\brequire\s*\(|\bfrom\s+['\"]")

# Fields that record a human decision. An agent never writes them: a person does, or `ppc` on a person's behalf.
DECISION_FIELD = re.compile(r"(approved_by|approved_under|settled_by_rule|red_approved_by|decided_by|accepted_reason|dropped_reason|budget_override_reason|mutation_override_reason|suite_override_reason|glanced_by|glance_skipped|mode_chosen_by|outside_by|outside_skipped|measure_command|measure_declined|code_scanner|from_profile|deploy_command|verify_command|rollback_command|ready_command|errors_command|alerts_command|mutation_command|allowed_tools|reread_by|tests_changes|tests_changed_by)[\"']?\s*:")
CONTRACT_DIR = re.compile(r"(^|/)(\.sddpp/|\.architect/additions\.yaml$|\.architect/ui\.md$)")

# `.sddpp/tools.yaml` records which tool a person chose for each role. Every line of it is a decision: swapping the tool an entry names, or
# widening an MCP server from read-only to read-write, touches no `decided_by` line, which is all DECISION_FIELD looks at. So the whole file is
# refused to an agent; `ppc decide-tool` writes it, and that command goes through the person (APPROVAL matches it).
TOOLS_FILE = re.compile(r"(^|/)\.sddpp/tools\.yaml$")

# `.sddpp/parallel.yaml` says how much of the parallel work pp-suite does, which includes launching chats: a person's choice, for the same
# reason as the tools. `ppc pace` writes it.
PACE_FILE = re.compile(r"(^|/)\.sddpp/parallel\.yaml$")

# `.sddpp/autonomy.yaml` says which slices start without the person being asked about each one (docs/autonomy-plan.md). `ppc delegate` writes it.
AUTONOMY_FILE = re.compile(r"(^|/)\.sddpp/autonomy\.yaml$")

# What the scanners leave out is a person's word that a finding is no secret, or that a vulnerability does not matter here. `ppc allow-secret`
# writes the first; the settings of the scanners can turn a rule off for good, so they are the person's too.
SCANNER_FILES = re.compile(r"(^|[/\s'\"=>])(\.gitleaksignore|\.gitleaks\.toml|osv-scanner\.toml)(?=$|[\s'\";&|)])")

# The commands that put a version in service and that go back (the `production` standard). `ppc deploy` and `ppc rollback` run them once a
# person picks it, and record it; run by hand, nobody decided it and nothing is recorded. The guard reads no YAML: `ppc` writes each on one
# line, in quotes when YAML needs them. A later line of the file may be an earlier decision, and what it names is held back too.
STANDARDS_FILE = ".sddpp/standards.yaml"
SERVICE_COMMAND = re.compile(r"^\s+(?:deploy|rollback)_command:[ \t]+(.+?)[ \t]*$", re.MULTILINE)
BEFORE_A_COMMAND = re.compile(r"[A-Za-z_]\w*=.*|env|exec|command|time|nohup|sudo")

# `.sddpp/ppc-version` names the commit of pp-suite whose `ppc` the project runs. Naming an older one would drop the rules added since, so
# `ppc init` is the only hand that writes it.
VERSION_FILE = ".sddpp/ppc-version"

# The state of the work is written by `ppc` and by no other hand (docs/enforcement.md, R2 and R21). Changing it by hand turns a rule off:
# `"phase": "red"` in active.json opens the locked tests, `mode: light` drops the strict cycle, `status: accepted` on a change request
# opens the design. A new slice is written `status: planned` and a new change request `status: open`; every later value is ppc's. The
# maturity reviews are written by `ppc maturity --record` from the reviewer's answers.
ACTIVE_FILE = ".sddpp/active.json"
MATURITY_DIR = ".sddpp/maturity/"
# The seal of the live state, written by `ppc` after each transition (tools/ppc/src/seal.mjs): a digest of active.json and the lifecycle lines
# of the slice in progress. A state that no longer matches it was changed by another hand, however the command was written, so the lock
# state is unknown. `_state_text` must build the same text as `stateText` in seal.mjs (tools/ppc/test/seal.test.mjs runs both).
# A git worktree has its own, in the folder its `.git` file names (`.git/worktrees/<name>/sddpp/`).
# See `_seal_path`.
SEAL_PLACE = re.compile(r"\.git/(?:[^\s'\"]*/)?sddpp/")
# With no slice in progress there may be no active.json, or the one `ppc` writes then: a merge or a checkout brings it or takes it away (as in seal.mjs).
NOTHING_IN_PROGRESS = ("\0", '{"slice":null,"phase":null}\n\0')
SEAL_LINE = re.compile(r"(status|phase|mode|started_at|red_approved_at):")
LIFECYCLE = (
    # (folder, pattern for one line of the file, pattern for a command line that writes it)
    (".sddpp/slices/", re.compile(r"^\s*(phase|mode|started_at|red_approved_at)\s*:|^\s*status\s*:(?!\s*[\"']?planned[\"']?\s*$)"),
     re.compile(r"\b(phase|mode|started_at|red_approved_at)\s*:|\bstatus\s*:(?!\s*[\"']?planned\b)")),
    (".sddpp/change-requests/", re.compile(r"^\s*status\s*:(?!\s*[\"']?open[\"']?\s*$)"), re.compile(r"\bstatus\s*:(?!\s*[\"']?open\b)")),
)

# The design revision a slice was planned against. Raising it says a person read what changed, which is what `ppc reread` records with their
# name (docs/enforcement.md, R23); planning a new slice writes the current one. `check-git` asks for the signature (C15).
SLICES = ".sddpp/slices/"
PLANNED_AGAINST = re.compile(r"^blueprint_revision\s*:\s*(.*?)\s*$", re.MULTILINE)
SLICE_IN_COMMAND = re.compile(r"\.sddpp/slices/[^\s'\";&|<>)]*")

TEST_PATH = re.compile(
    r"(^|/)(tests?|__tests__|spec)/"  # tests/, test/, __tests__/, spec/
    r"|[._-](test|spec)\.[a-z0-9]+$"  # name.test.ts, name_spec.rb
    r"|(^|/)test_[^/]+$",  # test_name.py
    re.IGNORECASE,
)

# The same idea for a command line, where a path is surrounded by spaces, quotes, `=`, `;` or `&&` instead
# of standing alone at the end of a string.
COMMAND_TEST_PATH = re.compile(
    r"(^|[\s'\"=(/])(tests?|__tests__|spec)/"
    r"|[._-](test|spec)\.[a-z0-9]+(?=$|[\s'\"):;&|<>])"
    r"|(^|[\s'\"=(/])test_[^\s/'\"]+",
    re.IGNORECASE,
)

# One word of a command line, with its quoted parts, and `git` with whatever options stand before its subcommand (`git -C <dir> checkout`):
# matched as options and not only as `git checkout`, because one of them was enough to hide the write.
ARG = r"""(?:[^\s'"\\;&|<>]|\\.|'[^']*'|"(?:[^"\\]|\\.)*")+"""
GIT_VALUE = r"(?:-[cC]|--git-dir|--work-tree|--namespace|--config-env|--super-prefix)"  # these take the next word
GIT = rf"\bgit(?:\s+(?:{GIT_VALUE}\s+{ARG}|(?!{GIT_VALUE}\s)-{ARG}))*\s+"
# The pre-push hook looks for secrets, and this option skips it.
SKIPS_THE_PUSH_HOOK = re.compile(GIT + r"""push\b(?:[^;&|\n'"]|'[^']*'|"[^"]*")*?\s--no-verify\b""")

# A shell command is suspicious when it names a test path AND does something that writes.
WRITES = re.compile(
    r"(>>?|\btee\b|\bmv\b|\bcp\b|\brm\b|\btruncate\b"
    # `git stash list` and `git stash show` only print
    rf"|{GIT}(checkout|restore|stash(?!\s+(?:list|show)(?=\s|$|[;&|)]))|apply|clean)"
    # what `git diff`, `log` or `show` prints, sent to a file: `git diff --output=<file>` (git takes `--outp` too)
    r"""|\bgit\b(?:[^\n;&|'"]|'[^']*'|"[^"]*")*?\s--outp(?:u|ut)?[=\s]"""
    # editing in place, wherever the flag stands: `sed -E -i`, `perl -pi -e` (`-MList`, `-Ilib` are other options)
    rf"|\b(sed|perl)(?:\s+{ARG})*?\s+(?:(?-i:-[a-zE]*i)|--in-place)"
    r"|open\([^)]*['\"][wa]"
    # interpreters and utilities that write without redirection (only in command position or as API calls,
    # so that `npm install` or a commit message mentioning "rename" is not mistaken for a write)
    r"|(^|[;&|]\s*)(ln|install)\s|\bdd\s[^|;&]*\bof="
    r"|writeFile|appendFile|createWriteStream|unlinkSync|\.unlink\(|rmSync|renameSync|\.write_text|\.write_bytes"
    r"|shutil\.(copy|move))",
    re.IGNORECASE,
)

# Redirections that only throw output away or join two streams: they write nothing, so they must not make a command look like a write.
NO_WRITE_REDIRECT = re.compile(r"(\d*|&)>>?\s*/dev/null|\d*>&\d")


# What `grep` searches for is not a redirection: `grep '^>>>>>>>' map.md`. Its quoted words are set aside when the quotes can be read for sure:
# with an escape, a heredoc, a comment, `$'...'` or a command or `${...}` inside double quotes, the command line stays as it is.
QUOTES = re.compile(r"'[^']*'|\"[^\"]*\"")
UNSURE_QUOTES = re.compile(r"""['"\\`#]|<<""")
STAGE = re.compile(r"""(?:'[^']*'|"[^"]*"|[^'";&|\n])+""")
GREP = re.compile(r"\s*grep\s")


def without_search_patterns(command: str) -> str:
    quoted = QUOTES.findall(command)
    if UNSURE_QUOTES.search(QUOTES.sub(" ", command)) or re.search(r"""\$['"]""", command) or any(q[0] == '"' and re.search(r"[`\\]|\$[({]", q) for q in quoted):
        return command
    return STAGE.sub(lambda m: QUOTES.sub("''", m.group(0)) if GREP.match(m.group(0)) else m.group(0), command)


def writes(command) -> bool:
    """True when a shell command appears to write something (see WRITES), not counting `2>/dev/null` and `2>&1`."""
    return bool(WRITES.search(NO_WRITE_REDIRECT.sub(" ", without_search_patterns(str(command)))))


# Text for `cat` to write to a file, in a heredoc whose delimiter is quoted: the shell expands and runs nothing in it, and `cat` only copies it.
# `ppc approve` inside it is a note in a log, not an approval. An unquoted delimiter (the shell runs `$(...)` in the text), a pipe, `;`, `&`
# or a backtick after the delimiter, or any command other than `cat` receiving the text, leaves it as it is.
INERT_HEREDOC = re.compile(
    r"(?P<head>\bcat\b[^\n|;&<`]*<<-?[ \t]*(?P<quote>['\"])(?P<tag>\w+)(?P=quote)[^\n|;&`$()]*\n)"
    r"(?P<body>.*?)(?P<end>^[ \t]*(?P=tag)[ \t]*$)",
    re.DOTALL | re.MULTILINE,
)


# The words of a commit message are text for git, not commands, when nothing in them can be expanded: single quotes never expand, and a
# double-quoted message with no `$`, backtick or backslash cannot either. A message that has one of those is left as it is. A `git commit`
# command ends at the first `;`, `&`, `|` or newline outside quotes, so `git commit -m "ok" && ppc approve SL-001` still shows its approval.
GIT_COMMIT = re.compile(GIT + r"""commit\b(?:[^\n;&|'"]|'[^']*'|"(?:[^"\\]|\\.)*")*""")
SAFE_MESSAGE = re.compile(r"""(?P<flag>\s-[a-zA-Z]*m\s*)(?:'[^']*'|"[^"$`\\]*")""")


def without_inert_text(command) -> str:
    """The command line without the text `cat` copies from quoted heredocs and the words of a commit message that nothing expands, so that a
    mention of an approval in them is not mistaken for one."""
    text = INERT_HEREDOC.sub(lambda m: m.group("head") + m.group("end"), str(command))
    return GIT_COMMIT.sub(lambda c: SAFE_MESSAGE.sub(lambda m: m.group("flag") + '""', c.group(0)), text)


# Asking `ppc` for help, and searching text, approve nothing (issue #1). `ppc` prints its usage and exits when `--help` or `-h` is one of its
# arguments, before it looks at the command. `grep` and `rg` only print what they find. Such a pipeline is set aside when every stage after
# the first is a filter that cannot write a file or run a program: `sort -o` and `uniq in out` write, so only the options listed pass.
# Anything that could feed the text to a shell, or that this reading could get wrong (an expansion, a group, a loop, a comment, a redirection to a file,
# an escape, `|&`), leaves the whole command line as it is.
JOINS_STREAMS = re.compile(r"(?:(?:\d*|&)>>?\s*/dev/null|\d*>&\d)(?=\s|$|[;&|])")
QUOTED = re.compile(r"'[^']*'|\"[^\"]*\"")
NOT_PLAIN = re.compile(r"""[$`(){}<>#\\]|\|&""")
SHELL_WORDS = re.compile(
    r"(^|[;&|\n])\s*(for|foreach|while|until|repeat|if|then|elif|else|fi|case|esac|select|do|done|end|function|alias|coproc)\b"
    r"|RIPGREP_CONFIG_PATH")
PIPELINE = re.compile(r"""(?:'[^']*'|"[^"]*"|\|(?!\|)|[^'";&|\n])+""")
HELP = re.compile(r"ppc(?:\s+[\w.-]+)*?\s+(?:--help|-h)(?:\s+[\w.-]+)*")
FILTER = re.compile(
    r"(?:head|tail)(?:\s+-(?:[nc]\s*)?\d+)*|wc(?:\s+-[lwcm]+)*|uniq(?:\s+-[cdui]+)*|sort(?:\s+-[bdfghiMnruVk]+[\d,.]*)*"
    r"""|cut(?:\s+-(?:d\s*(?:'[^']*'|"[^"]*"|[^\s'"])|[fc]\s*[\d,-]+))+""")


def _searches(stage) -> bool:
    try:
        words = shlex.split(stage)
    except ValueError:
        return False
    if not words or words[0] not in ("grep", "rg"):
        return False
    # `rg --pre <program>` and `rg --hostname-bin <program>` run a program.
    return words[0] == "grep" or not any(word.startswith(("--pre", "--hostname-bin")) for word in words)


def _only_shows_text(pipeline) -> bool:
    first, *rest = [stage.strip() for stage in ledger.segments(pipeline)]
    return bool(HELP.fullmatch(first) or _searches(first)) and all(FILTER.fullmatch(stage) or _searches(stage) for stage in rest)


def without_help_and_searches(command) -> str:
    """The command line without the pipelines that only print `ppc`'s help or search text (see JOINS_STREAMS and what follows it)."""
    text = JOINS_STREAMS.sub(" ", command)
    if NOT_PLAIN.search(text) or SHELL_WORDS.search(text) or re.search(r"['\"]", QUOTED.sub("", text)):
        return command
    return PIPELINE.sub(lambda m: " " if _only_shows_text(m.group(0)) else m.group(0), text)


# A redirection to a plain path (letters, digits, `.`, `/`, `_`, `-`) other than the file asked about writes something else. A target that is
# not a plain literal (`"$F"`, `$F`, a glob) is never set aside: the guard does not guess where it points.
OTHER_REDIRECT = re.compile(r"(?<![<>&\w])(?:\d*|&)>>?[ \t]*(?P<target>[\w./-]+)(?=\s|$|[;&|)])")


def without_other_redirects(command, name) -> str:
    return OTHER_REDIRECT.sub(lambda m: m.group(0) if name in m.group("target") else " ", str(command))


# What `npm test` runs is part of the proof: changing it makes tests pass without touching a test file.
PACKAGE_JSON = re.compile(r"(^|/)package\.json$")
TEST_SCRIPT = re.compile(r"[\"']test[\"']\s*:")
NPM_TEST_SCRIPT = re.compile(r"\bnpm\s+(pkg\s+(set|delete)\s+scripts\.test|set-script\s+test)", re.IGNORECASE)


def _read(path: Path, fallback):
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, ValueError):
        return fallback


def _state_text(root: Path) -> str:
    """active.json as written, then the lifecycle lines of the slice it names: what `ppc` seals (seal.mjs, stateText)."""
    active = _read(root / ".sddpp" / "active.json", "")
    try:
        data = json.loads(active)
    except ValueError:
        data = None
    slice_id = data.get("slice") if isinstance(data, dict) else None
    lines = []
    if isinstance(slice_id, str) and slice_id:
        folder = root / ".sddpp" / "slices"
        try:
            names = sorted(p.name for p in folder.iterdir())
        except OSError:
            names = []
        name = next((n for n in names if n == slice_id + ".md" or n.startswith(slice_id + "-")), None)
        front = re.match(r"---\n([\s\S]*?)\n---", _read(folder / name, "") if name else "")
        lines = [line for line in front.group(1).split("\n") if SEAL_LINE.match(line)] if front else []
    return active + "\0" + "\n".join(lines)


def _seal_path(root: Path):
    """Where the seal of this checkout is, or None outside git (seal.mjs, sealPath): in `.git` at the top of the repository, or in the folder
    a worktree's `.git` file names; a project that is a folder of its repository has its own, under the name of that folder."""
    project = root.resolve()
    for top in (project, *project.parents):
        dot = top / ".git"
        if not dot.exists():
            continue
        if dot.is_file():
            named = re.search(r"^gitdir: (.+)$", _read(dot, ""), re.MULTILINE)
            if not named:
                return None
            dot = top / named.group(1).strip()
        return dot / "sddpp" / project.relative_to(top) / "state.seal"
    return None


def seal_broken(root: Path) -> bool:
    """True when `ppc` sealed the state and it no longer matches. No seal: nothing is known, and the state is trusted as before."""
    path = _seal_path(root)
    sealed = _read(path, None) if path else None
    if sealed is None:
        return False
    now = _state_text(root)
    same = NOTHING_IN_PROGRESS if now in NOTHING_IN_PROGRESS else (now,)
    return sealed.strip() not in [hashlib.sha256(text.encode("utf-8")).hexdigest() for text in same]


def read_phase(root: Path):
    """Return (phase, problem). `problem` is set when the state file exists but cannot be trusted."""
    if seal_broken(root):
        return None, "the state of the work (.sddpp/active.json, or the lifecycle lines of the slice in progress) changed outside ppc since its last transition"
    state = root / ".sddpp" / "active.json"
    try:
        raw = state.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None, None
    except OSError as exc:
        return None, f"cannot read .sddpp/active.json ({exc})"
    try:
        data = json.loads(raw)
    except ValueError:
        return None, ".sddpp/active.json is not valid JSON"
    if not isinstance(data, dict):
        return None, ".sddpp/active.json is not an object"
    return data.get("phase"), None


def tests_open(root: Path) -> bool:
    """True when `ppc start` opened the tests of a refactor slice that pays test debt alone (found in the first real project,
    F-D13: such a slice could not add the tests it existed to add). Only the exact value true counts."""
    try:
        data = json.loads((root / ".sddpp" / "active.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(data, dict) and data.get("phase") == "refactor" and data.get("tests_open") is True


def _glob(pattern: str):
    """The small glob of `test_paths` (tools/ppc/src/globs.mjs): `**` crosses folders, `*` stays inside one, the rest is literal."""
    return re.compile(".*".join("[^/]*".join(map(re.escape, part.split("*"))) for part in pattern.split("**")))


def declared_tests(root: Path):
    """The project's own test files (`test_paths` in the blueprint), which `ppc` copies into active.json while a slice is in progress."""
    try:
        data = json.loads((root / ".sddpp" / "active.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    found = data.get("test_paths") if isinstance(data, dict) else None
    return [_glob(p) for p in found if isinstance(p, str) and p] if isinstance(found, list) else []


def _is_declared_test(path: str, root: Path, globs) -> bool:
    path = path.replace("\\", "/")
    inside = str(root).replace("\\", "/").rstrip("/") + "/"
    path = path[len(inside):] if path.startswith(inside) else path
    path = re.sub(r"^(\./)+", "", path)
    return any(g.fullmatch(path) for g in globs)


# The words of a command line that may be paths: what is left between spaces, quotes, redirections and the like.
WORDS = re.compile(r"""[^\s'"`;&|<>()=,]+""")


def _changes_the_test_script(tool, args) -> bool:
    """True when a tool call is about to change the `test` script of a package.json."""
    if tool in FILE_TOOLS:
        target = str(args.get("file_path") or "").replace("\\", "/")
        if not PACKAGE_JSON.search(target):
            return False
        old = [str(args.get("old_string", ""))] + [str(e.get("old_string", "")) for e in args.get("edits") or [] if isinstance(e, dict)]
        return bool(TEST_SCRIPT.search(_written_text(args) + "\n" + "\n".join(old)))
    if tool == "Bash":
        command = str(args.get("command", ""))
        if NPM_TEST_SCRIPT.search(command):
            return True
        return bool("package.json" in command and writes(command) and re.search(r"\btest\b", command))
    return False


def _written_text(tool_input):
    """Everything a file tool is about to write."""
    parts = [str(tool_input.get(key, "")) for key in ("content", "new_string")]
    for edit in tool_input.get("edits") or []:
        if isinstance(edit, dict):
            parts.append(str(edit.get("new_string", "")))
    return "\n".join(parts)


def _marked_lines(text, pattern):
    return {line.strip() for line in text.splitlines() if pattern.search(line)}


def _adds_a_line(args, root: Path, target: str, pattern=DECISION_FIELD) -> bool:
    """True when a file tool would write a line matching `pattern` (a decision, by default) that is not already there.

    An edit often shows such a line only as context (the `status` of a debt entry sits next to its
    `approved_by`); leaving an existing line as it is does not record a new one.
    """
    pairs = [(str(e.get("old_string", "")), str(e.get("new_string", ""))) for e in args.get("edits") or [] if isinstance(e, dict)]
    if "old_string" in args or "new_string" in args:
        pairs.append((str(args.get("old_string", "")), str(args.get("new_string", ""))))
    if "content" in args:
        try:
            existing = (root / target).read_text(encoding="utf-8")
        except OSError:
            existing = ""
        pairs.append((existing, str(args["content"])))
    return any(_marked_lines(new, pattern) - _marked_lines(old, pattern) for old, new in pairs)


def _target(args) -> str:
    return str(args.get("file_path") or args.get("notebook_path") or "").replace("\\", "/")


def _switches_hooks_off(payload) -> bool:
    """True when a tool call would write Claude Code's settings or the installed hook scripts (see HOOK_SETTINGS)."""
    if not isinstance(payload, dict):
        return False
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        target = _target(args)
        return bool(HOOK_SETTINGS.search(target) or HOOK_SCRIPTS.search(target))
    if tool == "Bash":
        command = str(args.get("command", ""))
        return bool(HOOK_SETTINGS_IN_COMMAND.search(command) and writes(command))
    return False


def _writes_the_panel(payload) -> bool:
    """True when a tool call would write the settings panel (see PANEL); reading it, or adding it to git, is fine."""
    if not isinstance(payload, dict):
        return False
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        return bool(PANEL.search(_target(args)))
    if tool == "Bash":
        command = without_inert_text(args.get("command", ""))
        return bool(PANEL.search(command)) and writes(command)
    return False


def _a_change_was_accepted(root: Path) -> bool:
    """True when a change request a person accepted is waiting to be carried out into the design."""
    for request in sorted((root / ".sddpp" / "change-requests").glob("CR-*.md")):
        try:
            text = request.read_text(encoding="utf-8")
        except OSError:
            continue
        if ACCEPTED.search(text) and DECIDED.search(text):
            return True
    return False


def _a_redraw_is_due(root: Path) -> bool:
    try:
        return bool(REDRAW.search((root / ".architect" / "ui.md").read_text(encoding="utf-8")))
    except OSError:
        return False


def _design_paths(payload):
    """The design paths a tool call would write, or an empty list."""
    if not isinstance(payload, dict):
        return []
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        target = _target(args)
        return [target] if DESIGN in "/" + target else []
    if tool == "Bash":
        command = without_inert_text(args.get("command", ""))
        return DESIGN_IN_COMMAND.findall(command) if DESIGN in command and writes(command) else []
    return []


def _writes_the_state(payload, root: Path):
    """What part of the work's state a tool call would write by hand (see ACTIVE_FILE, MATURITY_DIR, LIFECYCLE), or None."""
    if not isinstance(payload, dict):
        return None
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        target = _target(args)
        if target == ACTIVE_FILE or target.endswith("/" + ACTIVE_FILE):
            return "which slice is in progress and its phase (.sddpp/active.json)"
        if MATURITY_DIR in "/" + target:
            return "a maturity review (.sddpp/maturity/)"
        if SEAL_PLACE.search(target):
            return "the seal of the state (.git/sddpp/)"
        for folder, line, _ in LIFECYCLE:
            if folder in "/" + target and _adds_a_line(args, root, target, line):
                return f"the status, phase or mode of a file in {folder}"
        return None
    if tool == "Bash":
        command = str(args.get("command", ""))
        for name, what in ((ACTIVE_FILE, "which slice is in progress and its phase (.sddpp/active.json)"),
                           (MATURITY_DIR, "a maturity review (.sddpp/maturity/)"),
                           *((place, "the seal of the state (.git/sddpp/)") for place in sorted(set(SEAL_PLACE.findall(command))))):
            # As for the recorder's files: naming it in text, or reading it into another plain path, writes nothing.
            visible = without_other_redirects(without_inert_text(command), name)
            if name in visible and writes(visible):
                return what
        for folder, _, words in LIFECYCLE:
            if folder in command and writes(command) and words.search(command):
                return f"the status, phase or mode of a file in {folder}"
    return None


def _after_edits(args, before: str) -> str:
    """The text of a file once a file tool has run: replacing part of a line shows neither the field's name nor its old value."""
    if "content" in args:
        return str(args["content"])
    text = before
    for edit in [e for e in args.get("edits") or [] if isinstance(e, dict)] or [args]:
        old, new = str(edit.get("old_string", "")), str(edit.get("new_string", ""))
        if old:
            text = text.replace(old, new) if edit.get("replace_all") else text.replace(old, new, 1)
    return text


def _moves_a_slice_revision(payload, root: Path) -> bool:
    """True when a tool call would change which design revision an existing slice was planned against (see PLANNED_AGAINST)."""
    if not isinstance(payload, dict):
        return False
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        target = _target(args)
        if SLICES not in "/" + target:
            return False
        before = _read(root / target, None)
        return before is not None and PLANNED_AGAINST.findall(before) != PLANNED_AGAINST.findall(_after_edits(args, before))
    if tool == "Bash":
        command = without_other_redirects(args.get("command", ""), SLICES)
        if SLICES not in command or "blueprint_revision" not in command or not writes(command):
            return False
        # A file that is not there yet is a new slice; a folder, a glob or a variable may be any of them.
        named = SLICE_IN_COMMAND.findall(command)
        return not named or any(not re.fullmatch(r"[\w./-]+\.md", name) or (root / name).exists() for name in named)
    return False


def _writes_a_decision(payload, root: Path) -> bool:
    tool = payload.get("tool_name", "")
    args = payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        target = str(args.get("file_path") or args.get("notebook_path") or "").replace("\\", "/")
        return bool(CONTRACT_DIR.search(target)) and _adds_a_line(args, root, target)
    if tool == "Bash":
        command = str(args.get("command", ""))
        # In a command line the path follows a space, so look for the folder anywhere in it.
        named = any(place in command for place in (".sddpp/", ".architect/ui.md", ".architect/additions.yaml"))
        return bool(named and DECISION_FIELD.search(command) and writes(command))
    return False


def _writes_the_tools_file(payload) -> bool:
    """True when a tool call would write `.sddpp/tools.yaml`; reading it is fine."""
    if not isinstance(payload, dict):
        return False
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        return bool(TOOLS_FILE.search(str(args.get("file_path") or args.get("notebook_path") or "").replace("\\", "/")))
    if tool == "Bash":
        command = str(args.get("command", ""))
        return ".sddpp/tools.yaml" in command and writes(command)
    return False


def _writes_a_choice(payload, pattern, name) -> bool:
    """True when a tool call would write that file of `.sddpp/`, which holds a person's choice; reading it, or adding it to git, is fine."""
    if not isinstance(payload, dict):
        return False
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        return bool(pattern.search(_target(args).replace("\\", "/")))
    if tool == "Bash":
        command = without_inert_text(args.get("command", ""))
        return ".sddpp" in command and name in command and writes(command)
    return False


def _writes_what_the_scanners_skip(payload) -> bool:
    """True when a tool call would write a file that says what the scanners leave out; reading it, or adding it to git, is fine."""
    if not isinstance(payload, dict):
        return False
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        return bool(SCANNER_FILES.search(_target(args).replace("\\", "/")))
    if tool == "Bash":
        command = without_inert_text(args.get("command", ""))
        return bool(SCANNER_FILES.search(command)) and writes(command)
    return False


def _words(command):
    try:
        return shlex.split(command)
    except ValueError:
        return []


def _runs_a_service_command(payload, root: Path):
    """The project's deploy or rollback command that a tool call would run directly, or None. One a script runs inside is not seen."""
    if not isinstance(payload, dict) or payload.get("tool_name") != "Bash":
        return None
    named = [m.strip("'\"") for m in SERVICE_COMMAND.findall(_read(root / STANDARDS_FILE, ""))]
    if not named:
        return None
    for segment in ledger.segments(without_inert_text((payload.get("tool_input") or {}).get("command", ""))):
        words = _words(segment)
        while words and BEFORE_A_COMMAND.fullmatch(words[0]):
            words = words[1:]
        for command in named:
            own = _words(command)
            if own and words[:len(own)] == own:
                return command
    return None


def _writes_the_version(payload) -> bool:
    """True when a tool call would write `.sddpp/ppc-version`; naming it in text, or reading it into another file, writes nothing."""
    if not isinstance(payload, dict):
        return False
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    if tool in FILE_TOOLS:
        return ("/" + _target(args)).endswith("/" + VERSION_FILE)
    if tool == "Bash":
        command = without_other_redirects(without_inert_text(args.get("command", "")), VERSION_FILE)
        return VERSION_FILE in command and writes(command)
    return False


def _written_record(payload):
    """The file of the recorder's that a tool call would write ("answers.jsonl", the person's panel answers, or "uses.jsonl", which skills and
    MCP servers were used), or None. Only the recorder hook may write them; reading them is free."""
    if not isinstance(payload, dict):
        return None
    tool, args = payload.get("tool_name", ""), payload.get("tool_input") or {}
    for name in ("answers.jsonl", "uses.jsonl"):
        if tool in FILE_TOOLS and str(args.get("file_path") or args.get("notebook_path") or "").replace("\\", "/").endswith(name):
            return name
        if tool == "Bash":
            # Only a command that writes the file counts, not one that names it in text (a heredoc for cat, a commit message) or reads it and
            # sends the output to another plain path. Every other way of writing is still seen.
            command = without_other_redirects(without_inert_text(args.get("command", "")), name)
            if name in command and writes(command):
                return name
    return None


def _names_nothing(invocation: str, roots) -> bool:
    """An approval that does not say what it approves: a yes to it could be spent on another slice, in another folder (docs/parallel-plan.md, PAR-33)."""
    words = invocation.split()[1:]
    if words[:1] == ["approve-red"] or (words[:1] == ["reread"] and "--all" in words):
        return True
    if words[:1] != ["approve"]:
        return False
    names = [w for w in words[1:] if NAMED.match(w)]
    if not names:
        return True
    # a yes to start a slice is written like this too, so for one in progress the tests that were seen have to be named
    return "--red" not in words and any(ledger.active_slice(r) == names[0] for r in roots)


def decide(payload, root: Path, approvals: bool = True):
    """Return (exit_code, message) for one PreToolUse payload; the code is ASK when the person should be asked."""
    # The proof that a person decided is theirs alone: the agent writes neither the ledger nor the answers to its own question.
    record = _written_record(payload)
    if record == "answers.jsonl":
        return 2, "SDD.PP guard: .sddpp/answers.jsonl holds the person's answers in the question panel; only the recorder hook writes it."
    if record == "uses.jsonl":
        return 2, "SDD.PP guard: .sddpp/uses.jsonl records which skills and MCP servers were used; only the recorder hook writes it."
    if isinstance(payload, dict) and payload.get("tool_name") == "AskUserQuestion" and (payload.get("tool_input") or {}).get("answers"):
        return 2, "SDD.PP guard: the answers to a question are the person's; do not fill them in. Ask the question without `answers`."

    # Approvals belong to a human, whatever the phase. A human has decided when they picked, in the question panel, the option that
    # names exactly this command (`/pp` asks it that way); that answer is used up by the approval it allows.
    if approvals and isinstance(payload, dict) and payload.get("tool_name") == "Bash":
        command = without_help_and_searches(without_inert_text((payload.get("tool_input") or {}).get("command", "")))
        if APPROVAL.search(command):
            # What nobody may do is refused first: a yes to the approval is not a yes to the rest of the command, and a refusal keeps the answer.
            rest = decide(payload, root, approvals=False)
            if rest[0] == 2:
                return rest
            needed = [inv for inv in ledger.invocations(command) if APPROVAL.search(inv)]
            if any(_names_nothing(inv, [root, *_roots(payload)]) for inv in needed) and payload.get("permission_mode") not in ASKABLE_MODES:
                return 2, (
                    "SDD.PP guard: approvals are human decisions, and this one does not name what it approves, so no answer in the question panel counts for it. Run `ppc ask <id>` and "
                    "the option the person picks has the whole command."
                )
            if any(_names_nothing(inv, [root, *_roots(payload)]) for inv in needed) or not (needed and ledger.consume(root, needed, payload.get("session_id"), payload.get("tool_use_id"))):
                if payload.get("permission_mode") in ASKABLE_MODES:
                    return ASK, f"SDD.PP guard: approvals are human decisions. Approve this only if you decided it yourself. {ONLY_TEXT}"
                return 2, (
                    "SDD.PP guard: approvals are human decisions. Put this one to the person in the question panel: run `ppc ask <id>`, ask that "
                    "question with the AskUserQuestion tool, and the command they pick goes through (`/pp` does it). Only if the panel "
                    f"cannot be used do they run the command themselves. {ONLY_TEXT}"
                )

    service = _runs_a_service_command(payload, root)
    if service:
        return 2, (
            f"SDD.PP guard: `{service}` changes what is in service, and only a person starts it. Put it to them in the question panel "
            "(`ppc ask deploy` or `ppc ask rollback`): the command they pick runs it and records it."
        )

    if isinstance(payload, dict) and payload.get("tool_name") in FILE_TOOLS:
        # The same import written into a script that the shell runs later (`node approve.mjs`), where the command line shows nothing.
        text = _written_text(payload.get("tool_input") or {})
        if PPC_CODE.search(text) and LOADS_CODE.search(text):
            return 2, (
                "SDD.PP guard: this file would load ppc's own code, which goes around the ppc command line the guard reads. Run the `ppc` "
                "command instead; a human-only one goes through the question panel."
            )
    if isinstance(payload, dict) and payload.get("tool_name") == "Bash":
        command = without_inert_text((payload.get("tool_input") or {}).get("command", ""))
        if PPC_CODE.search(READS_A_PAGE.sub(" ", command)) and LOADS_CODE.search(command):
            return 2, (
                "SDD.PP guard: this command loads ppc's own code, which goes around the ppc command line the guard reads. Run the `ppc` "
                "command instead; a human-only one goes through the question panel."
            )

    # The tools a person chose are theirs, line by line: the file is written by `ppc decide-tool` and by no other hand.
    if _writes_the_tools_file(payload):
        return 2, (
            "SDD.PP guard: .sddpp/tools.yaml records which tool a person chose for each role, and every line of it is a decision. Do not edit "
            "it; put the choice to the person with `ppc decide-tool` (asked in the question panel), which writes it in their name."
        )

    if _writes_a_choice(payload, AUTONOMY_FILE, "autonomy.yaml"):
        return 2, (
            "SDD.PP guard: .sddpp/autonomy.yaml says which slices start without the person being asked, and only a person changes it. Do not edit "
            "it; put the choice to them in the question panel: ppc ask delegate."
        )

    if _writes_the_panel(payload):
        return 2, (
            "SDD.PP guard: .claude/skills/pp-settings/ is the settings panel, which saves what a person chooses. Only `ppc init` writes it: to "
            "update it, the person runs `ppc init --apply --update`."
        )

    if _writes_a_choice(payload, PACE_FILE, "parallel.yaml"):
        return 2, (
            "SDD.PP guard: .sddpp/parallel.yaml says how much of the parallel work pp-suite does, and only a person changes it. Do not edit it; "
            "put the choice to the person in the question panel: ppc ask pace."
        )

    if _writes_what_the_scanners_skip(payload):
        return 2, (
            "SDD.PP guard: this file says what the scanners leave out, and only a person decides that. For a finding that is not a secret, put it to "
            "them in the question panel: ppc ask secret --secret \"<id>\" --reason \"<why>\". Anything else in it they write by hand."
        )

    if isinstance(payload, dict) and payload.get("tool_name") == "Bash" and SKIPS_THE_PUSH_HOOK.search(without_inert_text((payload.get("tool_input") or {}).get("command", ""))):
        return 2, (
            "SDD.PP guard: --no-verify skips the hook that looks for secrets before a push. Push without it; if the hook stops the push, tell the "
            "person what it found and where."
        )

    if _writes_the_version(payload):
        return 2, (
            "SDD.PP guard: .sddpp/ppc-version names the version of ppc this project runs, and only `ppc init` writes it. To move to a newer "
            "one, the person runs `ppc init --apply --update` and reviews the diff."
        )

    # Decisions belong to a human too: no file tool or shell write may record one.
    if isinstance(payload, dict) and _writes_a_decision(payload, root):
        return 2, (
            "SDD.PP guard: approvals and exceptions are human decisions. Do not write approved_by, "
            "red_approved_by, decided_by, accepted_reason, dropped_reason, budget_override_reason, mutation_override_reason or suite_override_reason; ask the human to "
            "record them (ppc approve-slice, ppc approve-red, or an edit by hand)."
        )

    if _moves_a_slice_revision(payload, root):
        return 2, (
            "SDD.PP guard: blueprint_revision says which design a slice was planned against, and raising it says a person read what changed. "
            "Show it to them with `ppc ask reread`; `ppc reread` writes it, with their name."
        )

    phase, problem = read_phase(root)
    # While a slice is built, the hooks that hold its rules stay as they are; a broken state file counts as a slice in progress.
    if (phase is not None or problem) and _switches_hooks_off(payload):
        return 2, (
            "SDD.PP guard: a slice is in progress, and this would change what keeps its rules running (Claude Code's settings or the "
            "installed pp-suite hooks). Only the person changes them while a slice is built: stop and tell the person what you need."
        )

    # While a slice is built, the design changes only through a change request a person accepted.
    design = _design_paths(payload) if phase is not None or problem else []
    if design and not _a_change_was_accepted(root) and not (_a_redraw_is_due(root) and all(INTERFACE.search(p) for p in design)):
        return 2, (
            "SDD.PP guard: a slice is in progress, and .architect/ is the design, which a build does not edit. If the design is wrong or "
            "silent about what the slice needs, stop and open a change request (`ppc change-request --slice <id> ...`); once a person accepts "
            "it, /pp-change revises the design. To name the command that opens the real app, run `ppc app-check \"<command>\"`."
        )

    # The state of the work moves only through `ppc`, whose commands check each step.
    state = _writes_the_state(payload, root)
    if state:
        return 2, (
            f"SDD.PP guard: {state} is written by ppc, not by hand: `ppc start`, `ppc finish`, `ppc stop`, `ppc refactor`, `ppc "
            "change-request` and `ppc maturity --record` move it, each after its own checks. If the state looks wrong, stop and tell the "
            "person."
        )

    if problem is None and (phase not in LOCKED_PHASES or tests_open(root)):
        return 0, ""
    # Either the slice is in a locked phase, or the state file is broken: fail closed for test files.
    where = f"the slice is in the {str(phase).upper()} phase" if problem is None else "the lock state is unknown"
    prefix = f"{problem}, so test files are locked. " if problem else ""
    if not isinstance(payload, dict):
        return 2, f"SDD.PP guard: {prefix}unreadable hook payload while the test lock is active."

    tool = payload.get("tool_name", "")
    args = payload.get("tool_input") or {}
    if _changes_the_test_script(tool, args):
        return 2, (
            f"SDD.PP guard: {prefix}this would change the `test` script in package.json while {where}. "
            "What the tests run is locked with the tests: ask the human to reopen the RED phase."
        )
    if tool in FILE_TOOLS:
        target = str(args.get("file_path") or args.get("notebook_path") or "")
        if TEST_PATH.search(target.replace("\\", "/")) or _is_declared_test(target, root, declared_tests(root)):
            return 2, (
                f"SDD.PP guard: {prefix}{target} is a test file and {where}. "
                "Tests are locked: change production code, or ask the human to reopen the RED phase."
            )
    elif tool == "Bash":
        command = str(args.get("command", ""))
        globs = declared_tests(root)
        names_a_test = COMMAND_TEST_PATH.search(command) or (globs and any(_is_declared_test(w, root, globs) for w in WORDS.findall(command)))
        if names_a_test and writes(command):
            return 2, f"SDD.PP guard: {prefix}this command appears to modify test files while {where}."
    return 0, ""


# What may be a path in a command line: anything between spaces, quotes and shell operators.
WORD = re.compile(r"""[^\s"'`;&|<>()=]+""")


def _roots(payload):
    """The checkouts a tool call is judged by: the one the written file is in, and the session's too when the file keeps the hooks running;
    for a command, the one it runs in and each one it names."""
    root = ledger.project_root(payload)
    args = payload.get("tool_input") if isinstance(payload, dict) else None
    if not isinstance(args, dict):
        return [root]
    base = Path(payload["cwd"]) if isinstance(payload.get("cwd"), str) and payload["cwd"] else root
    if payload.get("tool_name") in FILE_TOOLS:
        own = ledger.root_of(base / _target(args), root) if _target(args) else root
        # The hooks of another checkout may be the ones this session runs: CLAUDE_PROJECT_DIR stays where it started (R5).
        return [own, root] if own != root and _switches_hooks_off(payload) else [own]
    roots = [root]
    if payload.get("tool_name") == "Bash":
        for word in dict.fromkeys(WORD.findall(str(args.get("command", "")))):
            if "/" in word or word == "..":
                other = ledger.root_of(base / os.path.expanduser(word), root)
                if other not in roots:
                    roots.append(other)
    return roots


def judge(payload):
    """`decide` for every checkout the call reaches: refused if one refuses. Only the first asks for the person's answer, which works once."""
    roots = _roots(payload)
    for root in roots:
        result = decide(payload, root, approvals=False)
        if result[0] == 2:
            return result
    return decide(payload, roots[0])


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except (ValueError, OSError):
        payload = None
    code, message = judge(payload)
    if code == ASK:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "ask", "permissionDecisionReason": message}}))
        sys.exit(0)
    if message:
        sys.stderr.write(message + "\n")
    sys.exit(code)


if __name__ == "__main__":
    main()
