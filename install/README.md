# install

**Status: built and tried once** (2026-10-26), through `ppc init`. `versions.json` holds the versions pp-suite was tested
with; nothing here is a claim about other versions.

```bash
node tools/ppc/bin/ppc.mjs init <project>                 # report only: checks and the commands it would run
node tools/ppc/bin/ppc.mjs init <project> --apply         # run the project-level steps that are missing
node tools/ppc/bin/ppc.mjs init <project> --apply --shim  # also write ~/.local/bin/ppc so the agent commands find ppc
```

What it checks: Node (minimum and tested version), git and that the project is a git repository, Python 3 (for the
guard), Spec Kit at the pinned release, Claude Code (informs only; below the version a feature pp-suite relies on needs, `min_for` in `versions.json`, it names that feature), the dependencies of ppc, `ppc` on the PATH, and, in the
project, Spec Kit initialized, the three extensions (`architect-pp`, `sddpp-guard`, `sddpp-cycle`) at the version in this repository, the guard script
(without it the guard fails open), the guard hook, the session-start hook and the compaction hook in `.claude/settings.json`.

What `--apply` does, in order, skipping what is already done (the last step writes the `/pp` skill, a plain file, into `.claude/skills/pp/`; a `/pp` that differs from this repository is reported and only rewritten with `--update`): `npm ci` for ppc; `specify init --here --force
--non-interactive --integration claude`; `specify extension add <path> --dev` for `architect-pp`, `sddpp-guard` and `sddpp-cycle`;
the removal of the ten Spec Kit skills this flow does not use (`specify`, `plan`, `tasks`, `implement`, `clarify`, `analyze`, `checklist`, `constitution`, `converge`, `taskstoissues`; the change shows in git, and the reasons are in [speckit-skills-review](../docs/speckit-skills-review.md)); and, only with `--shim`, a two-line shell script that runs this
checkout of ppc. The compaction hook (`PreCompact`) is written by `ppc init` itself, merged into `.claude/settings.json` when the step
runs, since Spec Kit has no compaction event; a settings file that is not valid JSON is refused, not overwritten. Spec Kit writes the other hooks with the project's `.venv/bin/python` when there is one; `ppc init` changes them
to `python3`, because git does not copy `.venv` to a new worktree and the relative path is not found from a subfolder: the hook would not start, and Claude Code goes on without it. When the project's
CI standard is `github` (`.sddpp/standards.yaml`), it writes `.github/workflows/pp.yml` once: the workflow checks out the project
with its whole history and pp-suite at the commit `ppc init` ran from (so that commit must be on GitHub), and runs
`ppc validate .` and `ppc check-git .`. A workflow that exists is never overwritten; GitLab is not written.

What it does not do, on purpose:

- **It does not install Spec Kit.** That is a global tool and third-party code. When it is missing, the report prints the
  command for the pinned commit. Read the code first.
- **It does not overwrite another program called `ppc`**, and it refuses to run on a project with uncommitted changes, so
  everything it does shows up as a diff you can review and revert.
- It does not clone The Architect. `versions.json` records the commit the design step was tried with.
- It does not replace a different version of an extension: it reports the difference and stops. With `--update` it removes and reinstalls an extension whose files differ. It compares the
  installed files with this repository's too, because a version number can stay the same while the files change (the demo project
  had `0.1.0` installed with older content). The fix it prints is to remove the piece and run `ppc init --apply` again.

Tried: against Spec Kit at the pinned commit, in a scratch project and a scratch home directory: from a bare git
repository to 14 checks ok, a second run did nothing, and `ppc status` ran through the shim. Not tried: macOS or Windows,
a project that already has its own `.claude/settings.json` hooks, an update path (new versions of the extensions).
