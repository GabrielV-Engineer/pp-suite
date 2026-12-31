# Plan: one place for the settings, `/pp-settings`

**Status: planned, not built.** Written on 2026-12-30. The owner has not chosen the interface yet. The work starts after
[parallel work](parallel-plan.md) is finished, because the first setting, the pace, comes from there.

## Why

The settings of a project already exist, and each one has its own door. To know how a project is set up, a person has to ask several
commands. `/pp-settings` would show them together and let the person change one.

**It keeps no copy.** It reads and changes the files that hold each setting today:

| Setting | Where it lives | How it changes |
|---|---|---|
| Pace: manual, assisted or automatic | `.sddpp/parallel.yaml` | `ppc ask pace`, then `ppc pace <pace>` |
| Cycle (light or strict) and size limit | `.architect/blueprint.yaml` | A change request. They are part of the design, so never directly |
| Security, observability, git, CI, experience, code review | `.sddpp/standards.yaml` | `ppc ask <standard>`, then `ppc decide-standard` |
| **Tests**: the command that runs them all | `.sddpp/parallel.yaml` | `ppc ask test` |
| **Tests**: mutation testing (no, at the close, at the close and in the CI) | `.sddpp/standards.yaml` | `ppc ask mutation` |
| **Tests**: the minimum mutation score, and whether tests are required | `.architect/blueprint.yaml` | A change request. They are part of the design, so they are only shown |
| Tools | `.sddpp/tools.yaml` | `ppc ask <role>`, then `ppc decide-tool` |
| Practices | `.sddpp/practices/`, or the person's own folder | `/pp-practices` |
| Map | `.sddpp/map/settings.json` | `ppc map --on` or `--off` |
| Building several slices without asking ([planned](autonomy-plan.md), not built) | `.sddpp/autonomy.yaml` | `ppc delegate` |

### The three paces

| Pace | pp-suite | The person |
|---|---|---|
| **Manual** (the default) | Keeps two chats from building the same slice | Makes the folders, opens the chats, joins the work and decides |
| **Assisted** | Proposes the slices, prepares the folders and joins them when they close | Opens the chats and decides |
| **Automatic** | Also opens the chats, through a coordinator | Only decides |

**No setting approves anything.** In all three, a person approves each slice, design change and debt.

## Two interfaces

Both pictures are mockups with the same settings, so that only the interface differs.

**A. The question panel.** You type `/pp-settings`, the chat lists the settings, and the panel asks about the one you name.

<p align="center">
  <img src="images/settings-question-panel.png" width="760" alt="Mockup, not built: the chat lists twelve settings, and a question panel offers the manual, assisted and automatic pace.">
</p>

**B. A fixed panel beside the chat.** The settings stay in view, with buttons and lists.

<p align="center">
  <img src="images/settings-side-panel.png" width="860" alt="Mockup, not built: the chat on the left, and on the right a fixed panel with the same twelve settings as buttons and lists.">
</p>

| | A. Question panel | B. Fixed panel |
|---|---|---|
| **When you see it** | When you ask for it | All the time, beside the chat |
| **What it shows** | The list in the chat, then up to 4 options for each question | Every setting at once |
| **Proof that a person decided** | Solved and in use: the answer is recorded, and the guard lets that command through once | To be designed: a command the panel runs is not a tool call of the agent, so the guard does not see it |
| **What it adds** | One skill | A Claude Code mod, installed and kept up to date apart |
| **Where it works** | Where `/pp` works today | Terminal, desktop app and VS Code, by the types of Claude Code 2.1.358. **Read, not tried** |
| **Cost** | Small | Larger, on a newer interface |

**Recommended: start with A.** Both would read the same `ppc settings --json`, so B can be added later without redoing A. B is worth it if
the person looks at the settings often; a project's settings change a few times in its life. **Decision: pending.**

## Tasks

| Id | What | Depends on | Status |
|---|---|---|---|
| SET-01 | `ppc settings [--json]`: every setting, its value and how it changes. Read only | — | pending |
| SET-02 | The `/pp-settings` skill with the question panel: shows the list and hands each change to the command that owns it | SET-01 | pending |
| SET-03 | The pace among the settings | PAR-10, PAR-11 and the coordinator, all built (#68, #71, #78) | pending |
| SET-04 | Try a fixed panel in VS Code in a throwaway project: that it opens, that a click arrives, and how to record that a person made it | — | pending, only if B is wanted |
| SET-05 | The fixed panel | SET-01, SET-04 | pending, only if B is chosen |
| SET-06 | The tutorial, how it works and the commands | The interface that is built | pending |
| SET-07 | The switch of [building several slices without asking](autonomy-plan.md), as in [the note below](#the-switch-for-building-without-asking) or better | SET-02, AUT-01 | pending |
| SET-08 | A section **Tests** with the three rows above, together and by that name, not under "advanced": what is hidden there is not found | SET-01 | pending |

### The switch for building without asking

Asked for by the owner on 2026-12-31. When this screen is built, it includes these rows, or something better:

| Row | Values |
|---|---|
| Now | Off, or "2 of 4 built", with *Stop* |
| Build several without asking me | Leads to the same explanation and the same question as everywhere else |
| Offer it when I approve a slice | No (the default) / Yes |
| Write small debt down without asking me | Yes / No, only while it builds that way |

The form can change. These cannot: the switch starts nothing by itself, stopping needs no question, and the screen keeps no copy of
`.sddpp/autonomy.yaml`.

## What must hold

- The agent cannot change a setting without the person's answer, as with the standards today. Test: the guard refuses it.
- The cycle and the size limit never change from here: the person is offered a change request.
- A project that never opens `/pp-settings` works as before.
- `ppc settings` shows the same values as the command that owns each one. Test: change each setting through its own command and read it here.
