"""Which checkout a tool call is judged by, with real git worktrees and the guard run as Claude Code runs it."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts" / "python"
IDLE = {"slice": None, "phase": None}
GREEN = {"slice": "SL-006", "phase": "green"}
SESSION = "s1"


def git(cwd, *args):
    subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", *args],
                   cwd=cwd, check=True, capture_output=True)


class CheckoutTest(unittest.TestCase):
    """docs/parallel-spike.md: CLAUDE_PROJECT_DIR stays where the session started when it moves into a worktree."""

    def repo(self, main_state, tree_state, sub=""):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        main = Path(tmp.name).resolve() / "main"
        (main / sub / ".sddpp").mkdir(parents=True)
        (main / sub / ".sddpp" / "active.json").write_text(json.dumps(main_state))
        git(main, "init", "-q")
        git(main, "add", "-A")
        git(main, "commit", "-qm", "base")
        tree = main / ".claude" / "worktrees" / "slice-SL-006"
        git(main, "worktree", "add", "-q", "-b", "slice/SL-006", str(tree))
        (tree / sub / ".sddpp" / "active.json").write_text(json.dumps(tree_state))
        return main / sub, tree / sub

    def run_hook(self, script, project, cwd, tool, **data):
        extra = data.pop("extra", {})
        payload = {"session_id": SESSION, "cwd": str(cwd), "tool_name": tool, "tool_input": data, "tool_use_id": "t1", **extra}
        env = {**os.environ, "CLAUDE_PROJECT_DIR": str(project)}
        return subprocess.run([sys.executable, str(SCRIPTS / script)], input=json.dumps(payload), env=env, cwd=project, capture_output=True, text=True)

    def code(self, project, cwd, tool, **data):
        return self.run_hook("guard.py", project, cwd, tool, **data).returncode

    def test_a_session_that_moved_into_a_locked_worktree_is_locked(self):
        main, tree = self.repo(IDLE, GREEN)
        self.assertEqual(self.code(main, tree, "Write", file_path=str(tree / "tests/a.test.ts"), content="x"), 2)
        self.assertEqual(self.code(main, tree, "Write", file_path="tests/a.test.ts", content="x"), 2)
        self.assertEqual(self.code(main, tree, "Bash", command="echo x > tests/a.test.ts"), 2)
        self.assertEqual(self.code(main, tree, "Write", file_path=str(tree / "src/a.ts"), content="x"), 0)

    def test_another_slice_does_not_lock_a_free_worktree(self):
        main, tree = self.repo(GREEN, IDLE)
        self.assertEqual(self.code(main, tree, "Write", file_path=str(tree / "tests/a.test.ts"), content="x"), 0)
        self.assertEqual(self.code(main, tree, "Bash", command="echo x > tests/a.test.ts"), 0)

    def test_a_write_from_a_free_checkout_into_a_locked_one_is_refused(self):
        main, tree = self.repo(GREEN, IDLE)
        self.assertEqual(self.code(main, tree, "Write", file_path=str(main / "tests/a.test.ts"), content="x"), 2)
        for command in (f"echo x > {main}/tests/a.test.ts", f"cd {main} && echo x > tests/a.test.ts", "cd ../../.. && echo x > tests/a.test.ts",
                        "echo x > ../../../tests/a.test.ts", f"cd {main} && git checkout HEAD~1 -- tests/a.test.ts", f"cp a --target-directory={main}/tests/"):
            with self.subTest(command=command):
                self.assertEqual(self.code(main, tree, "Bash", command=command), 2)
        main, tree = self.repo(IDLE, GREEN)
        self.assertEqual(self.code(main, main, "Bash", command="echo x > .claude/worktrees/slice-SL-006/tests/a.test.ts"), 2)
        self.assertEqual(self.code(main, main, "Write", file_path=str(tree / "tests/a.test.ts"), content="x"), 2)

    def test_a_locked_worktree_does_not_change_the_hooks_of_another_checkout(self):
        """docs/parallel-plan.md, PAR-01: a session that moved in runs the hooks of the folder it started in, which may have no slice."""
        hooks = (".claude/settings.json", ".claude/settings.local.json", ".specify/extensions/sddpp-guard/scripts/python/guard.py")
        main, tree = self.repo(IDLE, GREEN)
        for hook in hooks:
            for path in (str(main / hook), f"../../../{hook}"):
                with self.subTest(path=path):
                    self.assertEqual(self.code(main, tree, "Write", file_path=path, content="{}"), 2)
                    self.assertEqual(self.code(main, tree, "Edit", file_path=path, old_string="a", new_string="b"), 2)
        self.assertEqual(self.code(main, main, "Write", file_path=str(main / hooks[0]), content="{}"), 0, "with no slice here they are the person's")
        self.assertEqual(self.code(main, tree, "Write", file_path=str(main / "tests/b.test.ts"), content="x"), 0, "only the hooks are judged twice")
        main, tree = self.repo(GREEN, IDLE)
        self.assertEqual(self.code(main, tree, "Write", file_path=str(main / hooks[0]), content="{}"), 2)
        self.assertEqual(self.code(main, tree, "Write", file_path=str(tree / hooks[0]), content="{}"), 0)

    def test_a_project_in_a_folder_of_its_repository_is_found_in_the_worktree(self):
        main, tree = self.repo(IDLE, GREEN, sub="apps/web")
        self.assertEqual(self.code(main, tree, "Write", file_path=str(tree / "tests/a.test.ts"), content="x"), 2)

    def test_a_folder_that_is_no_worktree_of_the_project_is_judged_as_before(self):
        main, _ = self.repo(GREEN, IDLE)
        other, _ = self.repo(IDLE, IDLE)
        self.assertEqual(self.code(main, other, "Write", file_path=str(other / "tests/a.test.ts"), content="x"), 2)
        (main / "src").mkdir()
        self.assertEqual(self.code(main, main / "src", "Bash", command="echo x > ../tests/a.test.ts"), 2)

    def test_an_answer_given_in_a_worktree_lets_its_approval_through_there_once(self):
        main, tree = self.repo(IDLE, IDLE)
        label = "Yes — ppc approve SL-006"
        question = {"question": "Approve?", "options": [{"label": label, "description": ""}]}
        self.run_hook("record_answer.py", main, tree, "AskUserQuestion", questions=[question], extra={"tool_response": {"answers": {"Approve?": label}}})
        self.assertTrue((tree / ".sddpp" / "answers.jsonl").exists(), "ppc reads it in the worktree")
        # a second checkout named in the command neither asks for a second answer nor uses this one twice
        self.assertEqual(self.code(main, tree, "Bash", command=f"ls {main} && ppc approve SL-006"), 0)
        self.assertEqual(self.code(main, tree, "Bash", command="ppc approve SL-006"), 2)


if __name__ == "__main__":
    unittest.main()
