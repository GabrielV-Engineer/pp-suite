"""The hooks that say which slice is open read the checkout the session is in now, not the one it started in (docs/parallel-spike.md)."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

EXTENSIONS = Path(__file__).resolve().parents[2]


def git(cwd, *args):
    subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", *args], cwd=cwd, check=True, capture_output=True)


class MovedSessionTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.main, self.tree = self.base / "main", self.base / "main/.claude/worktrees/slice-SL-006"
        self.main.mkdir()
        git(self.main, "init", "-q")
        git(self.main, "commit", "-q", "--allow-empty", "-m", "base")
        git(self.main, "worktree", "add", "-q", "-b", "slice/SL-006", str(self.tree))
        # a `ppc` that prints the folder it was asked about
        (self.base / "bin").mkdir()
        ppc = self.base / "bin/ppc"
        ppc.write_text('#!/bin/sh\necho "$2"\n')
        ppc.chmod(0o755)

    def asked(self, script, stdin, extensions=EXTENSIONS):
        env = {**os.environ, "CLAUDE_PROJECT_DIR": str(self.main), "PATH": f"{self.base / 'bin'}{os.pathsep}{os.environ['PATH']}"}
        r = subprocess.run([sys.executable, str(extensions / "sddpp-cycle/scripts/python" / script)], input=stdin, env=env, cwd=self.main, capture_output=True, text=True)
        self.assertEqual((r.returncode, r.stderr), (0, ""))
        return r.stdout.strip()

    def test_a_session_that_moved_into_a_worktree_hears_of_that_one(self):
        for script in ("precompact.py", "session.py"):
            with self.subTest(script=script):
                self.assertEqual(self.asked(script, json.dumps({"cwd": str(self.tree)})), str(self.tree))
                self.assertEqual(self.asked(script, json.dumps({"cwd": str(self.main)})), str(self.main))

    def test_a_payload_that_says_nothing_or_a_missing_guard_falls_back_to_the_project(self):
        alone = self.base / "extensions"
        shutil.copytree(EXTENSIONS / "sddpp-cycle", alone / "sddpp-cycle")
        for script in ("precompact.py", "session.py"):
            for stdin in ("", "not json", "[]", "{}", '{"cwd": 3}'):
                with self.subTest(script=script, stdin=stdin):
                    self.assertEqual(self.asked(script, stdin), str(self.main))
            self.assertEqual(self.asked(script, json.dumps({"cwd": str(self.tree)}), alone), str(self.main))


if __name__ == "__main__":
    unittest.main()
