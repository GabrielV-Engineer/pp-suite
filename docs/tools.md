# Tools of the agent: skills, plugins and MCP servers

Written on 2026-11-21. The problem, in the owner's words: a person has a kit of skills, plugins and MCP servers, forgets to
ask for the right one (a modern-frontend skill instead of a technical prompt that gives a generic design), and cannot follow
the new ones that appear every week. pp-suite knows what each slice builds (its components, screens and capabilities), so it
can connect a tool to a slice without relying on anyone's memory. **A person always decides which tool a project uses.**

**A role is not a step.** A role chooses among tools the person has (which skill designs the interface, which MCP server reads the
database), so it needs a question and a decision. Claude Code's own commands that the model can run (`/code-review`, `/simplify`,
`/run`, `/claude-api build-eval`) come with every Claude Code: there is nothing to choose, so they are rows of the cycle's
[steps table](how-it-works.md#steps), and one standard (`code-review`) turns the review rows on or off. `security-review` stays a
role, since it was built and tested as one. The commands only the person can type (`/clear`, `/compact`) are neither: `ppc next`
suggests them.

## What exists

| Part | Status |
|---|---|
| **Inventory** (`src/inventory.mjs`, shown by `ppc init`): the skills (user, project, and those a plugin brings, named `plugin:skill`), the plugins that apply to the project and are not switched off, and the MCP servers (user, this project in `~/.claude.json`, and `.mcp.json`) | done (tests; each part broken on purpose). Run once on the owner's machine: it found the skills and MCP servers there, and no plugin for a project that has none. Not run on another machine, and not seen in a Claude Code session |

| **The file `.sddpp/tools.yaml`** ([schema](../contract/v0.1/schemas/tools.schema.json), [contract](contract-v0.1.md#tools-sddpptoolsyaml), `src/tools.mjs`): four roles (`ui-design`, `ui-capture`, `security-review`, `db-inspect`), each bound to a tool or `later` with a trigger or `not_needed` with a reason; rules `K01` (unknown or repeated role), `K02` (a `later` trigger happened) and `K03` (a role applies to a slice not yet closed and has no decision, one warning per role naming the slices) | done (tests; each rule, each signal and the loader broken on purpose). Optional: the example project has no file and still has no warning. **Not built:** the panel question and the guard rule (see below); nothing shows a role on a slice card or in a prompt yet |
| **`ppc decide-tool <role> ...`** (`src/lifecycle.mjs`): records a role's decision (adopt a tool with its kind, source, pinned version and, for an MCP server, its access; or `later` with a trigger; or `not_needed` with a reason), refuses what the contract refuses with a message that says what is missing, writes nothing when the result would be invalid, keeps an earlier decision in `history`, leaves other roles as they were | done (tests; each refusal, the history and the rollback broken on purpose; one equivalent mutant: dropping the role check still fails, through `K01`) |
| **The panel question, `ppc ask <role> [--tool <name> --kind <kind> ...]`** (`src/decisions.mjs`): with no tool named, "not needed" or "not yet" (a tool is named through Other, and the agent comes back with it); with one, a confirmation that carries the exact command. It says whether pp-suite found the tool on this machine (`hasTool` over the inventory) and, when it did not, that the name is the agent's own suggestion and is to be installed first, with the session restarted; it never claims either without having looked. It refuses what the command would refuse, so a person is never offered an option that fails | done (tests; each part broken on purpose; the labels were fed to the real recorder and guard scripts, including a `;` inside a quoted value). The agent prompt that asks it is not written (see below) |
| **The guard** (`sdd-pp/extension/sddpp-guard`): `ppc decide-tool` is human-only like every `ppc decide-*` except `decide-addition` (found already true, now tested); **the whole file `.sddpp/tools.yaml` is refused to an agent's write** (Edit, Write, MultiEdit, and a shell write), because the decision-field rule did not see an edit that swaps the tool or widens an MCP server's access and leaves `decided_by` alone: with the first rule of this section, that edit went through. Reading the file is free | done (Python tests; each rule broken on purpose). Not seen in a real Claude Code session, and a project installed earlier needs `ppc init --apply --update` to get the new guard |
| **`ppc tools`** (`renderTools` in `src/tools.mjs`): each role, its decision in words, the slices not yet closed that call for it (six named, the rest counted), and whether a chosen tool is on this machine; a missing one comes with what to do | done (tests; each part broken on purpose) |
| **Where the work happens** (the reason for all of the above): the slice's card (`ppc show`) has a **Tools** row, one line per role the slice calls for, with the tool chosen, "deferred", "not needed" or "no decision yet"; the project rules in `CLAUDE.md` have one line naming the adopted tools (`ppc constitution`, which `decide-tool` says to run); `/pp-build` tells the agent to use the chosen tool, never to pick one, to respect an MCP server's access and to report a role left undecided or a tool that was not available; `ppc next` and the session start list, beside the work, a role that slices ahead call for and nobody decided, and a deferred role whose trigger happened, as an item that holds nothing up; `/pp` knows the item (type `tool`) and may propose a tool the person has, saying it is its own suggestion | done (tests; each part broken on purpose; the commands run end to end on a copy of the example). **The prompts are text no agent has run yet**, and nothing verifies that an agent follows them (the hook that records use is planned) |
| **What stays opt-in** | The rules (`K01` to `K03`) judge a project only once it has `.sddpp/tools.yaml`, so a project that never touched the feature never fails `ppc validate --strict` for it; once the file exists, every role that pp-suite asks about and slices call for needs a decision (`later` and not needed count) or `K03` fails strict mode. `ppc next` is the other way round on purpose: it shows **one item** for the undecided roles even when there is no file, because nothing else tells a new project the feature exists, and "none is needed" is one click (it creates the file with those roles not needed). That changes what an earlier version of this document said ("a project with no file hears nothing") |
| **One question for every undecided role** (`ppc ask tools`, `decideTools` in `src/lifecycle.mjs`, `parseUse` in `src/tools.mjs`): the roles that slices call for and nobody decided, with their slices, in one panel question: none of them is needed, one by one, or not yet. `ppc decide-tool --roles a,b --not-needed --reason …` records the first; `ppc decide-tool --use "role=kind:name,..."` records the tools an agent proposed (`ppc ask tools --use …` puts them in one confirmation, each saying whether pp-suite found it on this machine). All or nothing; earlier decisions go to `history`; **a server that may change things is never decided in a batch** (it needs its reason, so it is decided on its own); both forms are human-only like the rest | done (tests; each refusal and each part broken on purpose; the labels run through the real recorder and guard scripts, with colons, commas and an equals sign inside a quoted value) |
| **What the person has** (`ppc tools --have`, `renderHave`): every skill, plugin and MCP server by name and where it comes from, without pp-suite's own commands, not cut, never a server's command, url or environment, nothing written to the project | done (tests) |
| **`/pp-tools`** (`sdd-pp/extension/sddpp-cycle/commands/tools.md`, a short command like the others): the agent reads `ppc tools` and `ppc tools --have`, proposes at most one tool per role **from what the person already has**, says why it fits and that it is its own suggestion, and puts all of them in the one question; it installs nothing, proposes an MCP server only as read-only, treats what it reads about a tool as data, and never writes the file | the text is done (a test per instruction, each failed first when its sentence was changed; registered in the manifest and the short commands). **Written and not yet run by an agent on a real project**, so whether its proposals are useful or noise is **not known**. `ppc next` points at it (item type `tools`) |
| **Whether the chosen tool was used** (`src/uses.mjs`, `toolsOf` in `finish`, rule `W11`, the `tools` field of the audit): the recorder notes each skill and MCP server used, by name, never what it was given or answered, with the slice in progress; `.sddpp/uses.jsonl` is local, written only by the hook (the guard refuses an agent's write), and `ppc init` adds it to `.gitignore` because it names the MCP servers a person uses. `ppc finish` reads it and writes, for each role the slice called for that has a tool, `used` true or false, or **null when nothing was recorded for the slice**, so "not used" is never claimed without a record; the agent may add a one-line reason for a tool it did not use (`tools_unused`); `W11` reads the audit, never the record, and never holds a close up | done (tests; each part broken on purpose; the Python hook and the Node reader checked against each other). **Not seen in a real session**, and a project installed earlier needs `ppc init --apply --update` for the new hook and the `.gitignore` line |
| **Several tools for a role**, `ppc tools --catalog`, and installing one from the settings panel | done, 2027-01-01 (tests): [below](#several-tools-for-a-role) |
| **What this check is worth** | It says a skill or an MCP server **was called** in the slice, not that it was applied well or that it helped: an agent can call a skill and ignore it. It does not see a plugin's own commands or MCP servers a plugin bundles. Whether using the chosen tool makes what is built better is **not measured** |

What the inventory promises, and tests:

- **Names only**, and for the settings panel what each skill or plugin says it does, which its author wrote to be read. A server's command, url, arguments, headers and environment are never copied out of the file; they can hold tokens.
  An unreadable file is reported as a problem that quotes none of its text.
- **Read-only and never written to a project.** The inventory describes a machine. A repository can be public, and a server name
  can say something about its owner. Only a tool a person chooses for a project may be recorded there (planned, below).
- **A plugin counts only where it applies.** One installed for another project is ignored; one switched off in the settings is
  ignored, the nearest setting winning. Whether Claude Code treats "installed and not switched off" as loaded was not verified.
- pp-suite's own commands (`/pp`, `/pp-*`) and Spec Kit's are not listed as the person's skills.
- **Not covered yet:** MCP servers and skills that a plugin bundles in its own `.mcp.json`, and plugin commands.

How a role applies to a slice (`src/tools.mjs`, from facts the project already records, never from a model's reading of text):

| Role | A tool in it is (`for`, said in the panel question) | Applies to a slice when |
|---|---|---|
| `ui-design` | a skill that guides layout, type, colour and polish while the screens are built | it touches a `frontend` component or names screens |
| `ui-capture` | something that opens the real app and saves screenshots, so the audit and your glance see what was built | it names screens |
| `security-review` | a reviewer that reads the changed code for security flaws before the slice closes | the security standard is **adopted** and it touches a `backend` or `database` component |
| `db-inspect` | something that reads the stored data directly, to check what a slice wrote | it touches a `database` component |
| `lean-code` | a skill that makes the agent write the smallest change that works and reuse what exists, never cutting validation, error handling or security | it adds code to a `frontend`, `backend` or `library` component |

Being on the machine is not being able to do the job. A tool may carry a **check**, a one-line command that shows it can do its job
here (for a capture tool, capturing one real screen), recorded with `ppc decide-tool --check-command "<command>"` and run by
`ppc tools --run-checks` (works, failed with the last line of its error, or no check recorded; it fails the command when a check
fails). `/pp-tools` tries a tool once before proposing it, and the command it tried becomes the check. `ppc tools --have` also lists
what comes with Claude Code itself, marked `(built-in)` (today `security-review`, seen in its skill list on 2026-11-23). Found in the
first real project: `playwright-cli` was on the machine and could not open a page, its browser not installed (F-T16), nor drive the
app's own window (F-T25); and `security-review` could only be "none" (F-T8).

The question about a role ends with "Why:", what a tool in it is for and the slices that call for it. Found in the first real project:
asked whether `db-inspect` needed a tool, the owner answered twice with a question of their own ("justify why, in which cases it
would be needed, and what it would be for").

These are a first guess from one project and one person (`lean-code` was added on 2026-12-13). A role with no signal that could be checked (documentation lookup was
considered) is left out until one exists.

**No rule asks whether a chosen tool is installed.** The validator reads the project's files; `ppc validate` runs in CI on
machines that are not the person's, where a machine-dependent warning would show up in every run. Availability is the inventory's job (`ppc
init`), as information.

## What is decided and not built (planned)

Decided with the owner on 2026-11-21. The file, its rules, the command, the panel question, the guard and `ppc tools` are built (above); the search for new tools was built on 2027-01-01 over the official catalog only ([below](#the-catalog)), and nothing searches GitHub. The agent prompt that proposes a tool (`/pp-tools`) is written and not run.

| Part | Decision | What it rules out, and why |
|---|---|---|
| Where a project records its choice (**built**: the file, its rules, the command, the panel question, the guard) | `.sddpp/tools.yaml`: a role (`ui-design`, `security-review`, `db-inspect`...) bound to a tool, with the choice's `decision` (`adopt`, `later` with a trigger, `not_needed` with a reason), `decided_by` and `decided_on`, like `standards.yaml` | A sixth standard: the standards are a closed list with fixed choices. Inside `.architect/`: the design is locked against the build, and which skill a person installed is not part of the product. Only a global `CLAUDE.md`: nothing links it to a slice and nothing can be checked |
| Which slices a tool applies to (**built**) | Fixed signals in code: the component kinds, the slice's screens, an adopted standard. The slice card, the `/pp-build` prompt and `ppc next` name the role | The model deciding at run time from free text: that is forgetting again. Injecting every installed tool: more active skills compete for attention (`docs/speckit-skills-review.md` removed ten for it) |
| MCP servers | Same file, with an `access` field that is required (`read-only`, or `read-write` with a recorded reason); pp-suite enables nothing. Changed while building: the first plan said "read-only and local"; "local or remote" is a different question, not asked yet | Treating them like skills: they reach data and credentials |
| Checking use (**built**) | The same `PostToolUse` recorder as the panel answers also notes, by name, each skill and MCP server used and the slice in progress (`.sddpp/uses.jsonl`); `ppc finish` writes into the audit whether the tool chosen for each role the slice called for was used; `W11` warns when it was not and no reason was given | The agent's own report as proof (it can be false); `skillUsage` in `~/.claude.json` (global per user, not per slice); a rule that reads the local record (CI has none) |
| Finding new tools (**built** for the official catalog, in another form) | A separate later step: a live search of Anthropic's list and GitHub, candidates shown with their source, licence, last commit and what they ship (scripts, hooks, servers), adopted under `THIRD_PARTY.md`. Built only after the rest has been used on one real project | A list kept inside pp-suite: it would claim "the best" without measuring and go stale in weeks. Anthropic's list alone: it leaves out most of GitHub |

**Observed before building the hook** (2026-11-21, `claude -p` 2.1.327, in scratch directories): `PreToolUse` and `PostToolUse` both fired for the `Skill` tool,
with `tool_input.skill` holding the skill's name; a plugin's skill arrived as `plugin:skill` (`probeplug:hello`, loaded with `--plugin-dir`), the same name the inventory gives it;
and for an `mcp__*` tool, whose payload has `mcp_server: { name, source }` (`name` is the server's name in the inventory). **Then run for real:** `record_answer.py`, registered directly as a `PostToolUse` hook in a `claude -p` session, noted a project skill and an
MCP tool with the slice in progress, by name only. **Not observed:** an interactive or VS Code session, and the recorder run through Spec Kit's event dispatcher from a
project installed with `ppc init` (it is the hook `ppc init` already verifies for the panel answers, but that path was not run for this).

## Several tools for a role

Decided by the owner on 2027-01-01: a role takes from one to ten tools, so that a subject has all that it needs. The file writes one as `tool` and
several as `tools`, so a project that has one each reads as before.

- **More is not better.** The more tools an agent can take, the more often it takes the wrong one. The panel says so from the fourth of a role.
  `/pp-tools` still proposes one for each.
- **A tool can be a program of the terminal** (`kind: cli`), such as `gh` or `terraform`. The record of a slice cannot see one, so its audit says
  `used: null`, never "not used".
- **Each tool has its own account in the audit.** `W11` warns about a role only when none of its tools was used and nothing says why.
- **Seven more roles.** pp-suite never asks about them, and never warns when they have no tool. An adopted one is named in `CLAUDE.md`, with the time at which it is used when
  no slice calls for it.

| Role | A tool in it is | Used |
|---|---|---|
| `code-help` | something that helps to write the code, such as the documentation of the libraries | in a slice that adds code |
| `test-help` | something that writes or runs tests, such as a browser | in a slice that adds code |
| `review-help` | a reviewer besides the one that runs when a slice closes | in a slice that adds code |
| `plan-tracker` | the tracker or the documents of the team | while planning |
| `git-host` | something that reads and opens pull requests and looks at the CI | for pull requests and the CI |
| `cloud` | something that knows the cloud of the project, or its infrastructure files | for the infrastructure and a release, and in a slice that touches `infra` |
| `monitoring` | something that looks at errors, logs and metrics | while looking at errors in service |

### The catalog

`ppc tools --catalog [--for <role>] [--search "<words>"]` lists the plugins of `claude-plugins-official`, the most installed first. It reads the copy that
Claude Code keeps on the computer, so it downloads nothing and pp-suite has no list of its own to go stale. Which plugins fit a role comes from the
category or the words that each one says of itself: it is a first filter, not a judgement, and *Everything* shows the rest.

<p align="center">
  <img src="images/settings/panel-tools.png" width="560" alt="Adding a tool to look at errors: what the project uses, what is on this computer, and the official catalog with its installs.">
</p>

**What the project uses is a clue.** A library in `package.json`, `pyproject.toml` or a `requirements` file, or a file such as `main.tf` or `vercel.json`,
names a plugin, and the panel shows the proof: "@sentry/node is in package.json". Only files that git tracks are read.

### Installing one

pp-suite never installs a tool by itself. In `/pp-settings`, *See it* shows who made a plugin, where it comes from, its version, and how many tokens it
adds to every chat when Claude Code knows it. *Install it* then runs `claude plugin install <name>@claude-plugins-official`, for you in this
project or for everyone in it. It accepts nothing for you: a plugin that asks to run a command of its own is not installed, and the panel gives you the
command for a terminal. Saving is what writes the tool in `.sddpp/tools.yaml`.

<p align="center">
  <img src="images/settings/panel-install.png" width="560" alt="The panel before installing a plugin: where it comes from, its version, how many tokens it adds to every chat, and for whom it is installed.">
</p>

Tried on 2027-01-01 in the terminal of Claude Code 2.1.358: a plugin with no code of its own was searched, installed for one project, saved, and then uninstalled. Not
seen in VS Code, and not tried with a plugin that asks a person to accept a command.

- **pp-suite has not read what the catalog has**, and the panel says it. The two it read are named below.
- Claude uses it after a new chat or `/reload-plugins`. Signing in is between you and the plugin; pp-suite never sees it.
- A tool from somewhere else is installed by you, and added by its name.

## Ponytail, the known tool for `lean-code` (2026-12-13)

A role names no tool, with one exception decided by the owner on 2026-12-13 (and used for a second role on 2026-12-31, below): **a role may name one known tool**, read by pp-suite at a
pinned version. pp-suite never installs it and never picks it: `ppc ask lean-code` offers it beside "not needed", says whether it is on
this machine (the inventory), and gives the two commands to install it when it is not. The person decides, as for every role. The
earlier rule ("pp-suite does not recommend a tool", and "a list kept inside pp-suite" ruled out in the table above) still holds for
everything else: one tool for one role, named because it was read, not because it was measured as the best.

| | |
|---|---|
| What | [Ponytail](https://github.com/DietrichGebert/ponytail), "lazy senior dev mode": before writing, the agent takes the first rung that works (does it need to exist; is it already in the codebase; the standard library; an installed dependency; one line; otherwise the minimum code). It never cuts validation at trust boundaries, error handling that prevents data loss, security or accessibility |
| Version read | plugin 5.4.0, commit `5cc6136` (2026-12-13): `skills/ponytail`, `skills/ponytail-debt` and `skills/ponytail-review`, read as data in a scratch directory. Not installed and not run by pp-suite |
| Licence | MIT. No code of it is in pp-suite, so `THIRD_PARTY.md` has no entry; the `shortcut:` convention is an idea, credited in the README |
| What installing it adds | Its skills and commands, and **hooks**: after every turn they write a row of cost and tokens to `~/.config/ponytail/band/<project>.csv` (its `ledger` setting, on by default), and can send that row to a webhook you give it (empty by default, so nothing leaves the machine). Read its settings before installing it |
| Where pp-suite wins | pp-suite's rules come first. Test first, not its "one small test" after the code. A change of scope goes through a change request, even when its `ultra` level argues against the request. **Do not use `/ponytail-task-to-pr` inside the cycle**: it opens its own worktrees and pull requests outside the slices |
| What is claimed | Nothing measured by pp-suite. Its own README reports 53% less code on its own benchmark; pp-suite did not reproduce it |

**What pp-suite takes from it without installing anything:**

- **The `shortcut:` comments become proposed debt** (`src/shortcuts.mjs`, `ppc shortcuts <slice>`). A comment of the form
  `shortcut: <the limit>, <when to upgrade>` (or the older `ponytail:`) marks a simplification left on purpose. `ppc shortcuts` reads
  the lines a slice's commits added, keeps those still in the code, in any language whose comments start with `#`, `//`, `/*`, `--`,
  `;` or `<!--`, and splits each into its limit and its trigger (none named is flagged: Ponytail calls those the ones that rot). At the
  audit the agent puts them to the person (all, pick, none), and `--propose-debt [--only <file:line>,...]` writes one proposed entry per
  component, kind `design`, origin `shortcut`. Done (tests; a shortcut from before the slice, one the slice added and removed, and an
  unknown `file:line` each tested; three mutations caught). **Not seen in a session.**
- **The existing files on the card** (`src/fileindex.mjs`): its second rung, "is it already in the codebase?", is what the card of a
  slice in progress answers (see [commands](commands.md)).

**A pilot of the files on the card (2026-12-13), and what it does not show.** Run in a scratch directory with `claude -p` (Claude Code
2.1.345, `claude-sonnet-5-5`), 3 runs per arm, 1.17 USD in all, with the stop rule written before any run. Both arms had pp-suite
installed; one had `main`'s card and prompts, the other this card ("Existing files") and the "Reuse before you write" rule. The
project was the example app with SL-001 closed, a `src/lib/text.ts` that exports `squish()` (trim and collapse spaces), four other
helpers described in the map, and SL-002 in progress with a criterion that needs exactly that. **Both arms reused `squish()` in 3 of
3 runs**, with the same diff (an import and a test). Read by hand: without the row, the agent found it by listing or reading `src/`,
which is 9 files. So the scenario tells nothing about the row, and nothing is claimed for it. Two of the three runs with the row did
run `ppc show SL-002 --files`, so the agent reads it. A fair test needs a project large enough that an agent does not read all of it;
on a real one (174 files in one component) the card shows folders only, which is the case the row helps least.

## `security-guidance`, the known tool for `security-review` (2026-12-31)

| | |
|---|---|
| What | [Anthropic's plugin for Claude Code](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/security-guidance). It warns on known patterns as a file is edited (no model), has a model review the changes at the end of each turn, and reviews each commit more deeply |
| Version read | 2.0.27, commit `c9308d8` (2026-12-18), read as data. Not installed and not run by pp-suite |
| Licence | Apache-2.0. No code of it is in pp-suite |
| What installing it adds | Hooks that run by themselves; the Agent SDK, which it installs in `~/.claude/plugins/data/` (about 450 MB). It needs Claude Code 2.1.144 and Python 3.8 or later |
| What it costs | Extra tokens on every turn that changes code: the review uses the newest Opus unless `SECURITY_REVIEW_MODEL` names another. `ENABLE_STOP_REVIEW=0` turns off the one at the end of the turn |
| What leaves the machine | The changes, the file paths and contents go to the model, as in any session of Claude Code |
| What it does not do | It does not block, and it leaves no record that `ppc` can read. So the audit says `used: null` for it, never "not used", and pp-suite's own checks (secrets, dependencies, the review steps) stay as they are |

## What this does not claim

- That a bound skill makes what is built better. The plan measures that the chosen tool **was used**, not that it helped; whether it
  helps is a separate test (a UI slice with and without the skill, judged with `ppc rubric`) and a small one.
- That the roles and signals above are the right ones. They are a first guess from one project and one person.
- That Ponytail makes what pp-suite builds smaller or better. It is named because it was read and its rules agree with pp-suite's; its
  effect inside the cycle is not measured.
