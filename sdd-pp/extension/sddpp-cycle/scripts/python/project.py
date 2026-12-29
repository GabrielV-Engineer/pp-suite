"""The project a hook of this extension speaks about: the one the session is in now.

A session can move into a git worktree, which has its own slice, while CLAUDE_PROJECT_DIR stays where it started. The guard already works that
out (`ledger.project_root`), so it is asked, from the extension installed beside this one, and not written twice.
"""
import json
import os
import sys
from pathlib import Path

GUARD = Path(__file__).resolve().parents[3] / "sddpp-guard" / "scripts" / "python"


def project_root(stdin_text: str) -> Path:
    """Never fails: without the guard, or with a payload that says nothing, it is the project Claude Code names, else this folder."""
    named = Path(os.environ.get("CLAUDE_PROJECT_DIR") or Path.cwd())
    try:
        sys.path.append(str(GUARD))
        import ledger
        return ledger.project_root(json.loads(stdin_text))
    except Exception:  # a hook that fails must not stop the session
        return named
