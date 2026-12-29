#!/usr/bin/env python3
"""SDD.PP before a compaction: tell the summary what to keep.

Runs as a Claude Code PreCompact hook. Spec Kit's events cannot register it (its event list has no compaction), so `ppc init`
writes it into `.claude/settings.json` itself. Claude Code uses what this prints as the instructions of the summary that
replaces the conversation. It asks `ppc session --compact`, which prints nothing outside a pp-suite project.

It never blocks a compaction: it always exits 0, and prints nothing when `ppc` is missing or fails.
"""
import shutil
import subprocess
import sys
from pathlib import Path

import project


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
        payload = sys.stdin.read()
    except (OSError, ValueError):
        payload = ""
    text = instructions(project.project_root(payload))
    if text:
        sys.stdout.write(text)
    sys.exit(0)


if __name__ == "__main__":
    main()
