#!/usr/bin/env python3
"""SDD.PP before a compaction: tell the summary what to keep.

Runs as a Claude Code PreCompact hook. Spec Kit's events cannot register it (its event list has no compaction), so `ppc init`
writes it into `.claude/settings.json` itself. Claude Code uses what this prints as the instructions of the summary that
replaces the conversation. It asks `ppc session --compact`, which prints nothing outside a pp-suite project.

It never blocks a compaction: it always exits 0, and prints nothing when `ppc` is missing or fails.
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path


def instructions(root: Path, ppc=None) -> str:
    exe = ppc or shutil.which("ppc")
    if not exe:
        return ""
    try:
        result = subprocess.run([exe, "session", str(root), "--compact"], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError):
        return ""
    return result.stdout if result.returncode == 0 else ""


def main() -> None:
    try:
        sys.stdin.read()  # the payload (trigger: manual or auto, custom_instructions) is not needed
    except OSError:
        pass
    root = Path(os.environ.get("CLAUDE_PROJECT_DIR") or Path.cwd())
    text = instructions(root)
    if text:
        sys.stdout.write(text)
    sys.exit(0)


if __name__ == "__main__":
    main()
