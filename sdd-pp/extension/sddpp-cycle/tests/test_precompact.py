import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "python" / "precompact.py"


def fake_ppc(directory: Path, body: str) -> Path:
    path = directory / "ppc"
    path.write_text("#!/bin/sh\n" + body + "\n")
    path.chmod(path.stat().st_mode | stat.S_IEXEC)
    return path


class PreCompact(unittest.TestCase):
    """Claude Code's PreCompact hook: its stdout becomes the instructions of the compaction summary. It must never block a
    compaction (exit 2 or a "block" decision would), so it always exits 0, and prints nothing when ppc cannot answer."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.bin = self.tmp / "bin"
        self.bin.mkdir()

    def run_script(self, stdin='{"hook_event_name": "PreCompact", "trigger": "auto"}'):
        env = {"PATH": f"{self.bin}{os.pathsep}/usr/bin:/bin", "CLAUDE_PROJECT_DIR": str(self.tmp)}
        return subprocess.run([sys.executable, str(SCRIPT)], input=stdin, capture_output=True, text=True, env=env)

    def test_prints_what_ppc_session_compact_prints_for_the_project(self):
        fake_ppc(self.bin, 'echo "keep SL-002"; echo "args: $@"')
        result = self.run_script()
        self.assertEqual(result.returncode, 0)
        self.assertIn("keep SL-002", result.stdout)
        self.assertIn(f"args: session {self.tmp} --compact", result.stdout)

    def test_never_blocks_a_compaction_whatever_happens(self):
        for body in ('echo "half"; exit 2', "exit 1", 'echo \'{"decision": "block"}\'; exit 3'):
            with self.subTest(body=body):
                fake_ppc(self.bin, body)
                result = self.run_script()
                self.assertEqual((result.returncode, result.stdout), (0, ""))

    def test_says_nothing_when_ppc_is_not_installed_and_accepts_any_payload(self):
        for payload in ("", "not json", '{"trigger": "manual", "custom_instructions": "x"}'):
            with self.subTest(payload=payload):
                self.assertEqual((self.run_script(stdin=payload).returncode, self.run_script(stdin=payload).stdout), (0, ""))


if __name__ == "__main__":
    unittest.main()
