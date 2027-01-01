# Plan: one place for the settings, `/pp-settings`

**Status: built**, on 2026-12-31, after a [trial](settings-spike.md) in VS Code and in the terminal of Claude Code 2.1.358. What it does is in
[how it works](how-it-works.md#the-settings-panel), and how to use it in [the tutorial](how-to-use.md#step-5-choose-the-rules-and-the-tools). The owner saw the
finished panel in VS Code on 2027-01-01 and asked for the [changes below](#after-seeing-it-in-vs-code). With them, it was used in the terminal. On the same day the owner asked
for the settings [by subject](#by-subject); the first of three parts is built.

## Why

The settings of a project already exist, and each one has its own door. To know how a project is set up, a person has to ask several
commands. `/pp-settings` shows them together and lets the person change them.

**It keeps no copy.** It reads and changes the files that hold each setting today:

| Setting | Where it lives | How it changes |
|---|---|---|
| Pace: manual, assisted or automatic | `.sddpp/parallel.yaml` | `ppc ask pace`, then `ppc pace <pace>` |
| Cycle (light or strict) and size limit | `.architect/blueprint.yaml` | A change request, since they are part of the design. Saving in the panel opens it, accepts it and carries it out |
| Security, observability, git, CI, experience, code review | `.sddpp/standards.yaml` | `ppc ask <standard>`, then `ppc decide-standard` |
| **Tests**: the command that runs them all | `.sddpp/parallel.yaml` | `ppc ask test` |
| **Tests**: mutation testing (no, at the close, at the close and in the CI) | `.sddpp/standards.yaml` | `ppc ask mutation` |
| **Tests**: the minimum mutation score, and whether tests are required | `.architect/blueprint.yaml` | The same |
| Tools | `.sddpp/tools.yaml` | `ppc ask <role>`, then `ppc decide-tool` |
| Practices, *Instructions* in the panel | `.sddpp/practices/`, or the person's own folder | `/pp-practices`, or the file by hand |
| Map | `.sddpp/map/settings.json` | `ppc map --on` or `--off` |
| Building several slices without asking ([plan](autonomy-plan.md)) | `.sddpp/autonomy.yaml` | `ppc delegate` |

### The three paces

| Pace | pp-suite | The person |
|---|---|---|
| **Manual** (the default) | Keeps two chats from building the same slice | Makes the folders, opens the chats, joins the work and decides |
| **Assisted** | Proposes the slices, prepares the folders and joins them when they close | Opens the chats and decides |
| **Automatic** | Also opens the chats, through a coordinator | Only decides |

**No setting approves anything.** In all three, a person approves each slice, design change and debt.

## The panel

`/pp-settings` opens a panel of pp-suite inside Claude Code, in VS Code and in the terminal. **Nothing changes until you press *Review and
save***: you see what was and what will be, and save it all once.

<p align="center">
  <img src="images/settings/in-vscode-wide.png" width="860" alt="Mockup: VS Code with the chat on the left and the settings panel on the right.">
</p>

Claude Code places it. With room it sits beside the chat (VS Code from 800 px; a full-screen terminal from 110 columns). Without room it sits
above the prompt, about 12 rows high in VS Code, in a compact form with one line per setting.

<p align="center">
  <img src="images/settings/in-vscode-narrow.png" width="860" alt="Mockup: a narrow chat, with the compact panel above the prompt.">
</p>

The mockups of every section, in both places:
[Overview](images/settings/1-overview.png) ·
[Work, you lead](images/settings/2-work-you-lead.png) ·
[Work, Auto with a subscription](images/settings/3-work-auto-subscription.png) ·
[Work, Auto with the API and parallel](images/settings/4-work-auto-api-parallel.png) ·
[Tests](images/settings/5-tests.png) ·
[Quality](images/settings/6-quality.png) ·
[Git & CI](images/settings/7-git-and-ci.png) ·
[Tools](images/settings/8-tools.png) ·
[Review and save](images/settings/9-review-and-save.png) ·
[the terminal](images/settings/in-cli.png) ·
compact [Overview](images/settings/compact-overview.png) and [Work](images/settings/compact-work.png)

The panel in a terminal: [Overview](images/settings/panel-overview.png), [Areas](images/settings/panel-areas.png) and, before the areas, [Work, Auto](images/settings/panel-auto.png).

**Where it differs from the mockups:**

- **Production is a button that goes to the chat.** Adopting it needs the project's own commands, and each one is asked there.
- **A limit is not required to start Auto.** The use of a plan may not be known yet, so the panel shows the limits and does not hold the list for them.
- **After saving Auto, `/pp` is left in the prompt** for the person to send. The panel starts nothing by itself.
- **The dollars of Auto are counted from when the list began**, and not for each run.

### After seeing it in VS Code

Decided by the owner on 2027-01-01, with the finished panel open in VS Code:

- **The cycle, the size limit, the minimum mutation score and whether tests are required are chosen in the panel**, and saved with everything else.
  Before, a button left a `/pp-change` in the prompt, so a change took two screens. *Save* is now the acceptance. The review says that it is a
  change to the design and asks whether the slices already planned still fit. While a slice is built, or Auto runs, they are only shown.
- **Only the explanation of the chosen option is shown.**
- **A tool is chosen in a list of its own**, with its kind and one line of what it does, and a search when there are more than 8. Nothing is sorted or
  hidden by guessing what fits a role. The tool that pp-suite knows for the role is told apart when it is not installed, with its command.
- **The standards have every answer that `ppc` takes**: also *Later*, with what it waits for, and *Your own rule*, with its text.
- **What is chosen is orange.** VS Code drops the color of the words in a button, and fills a primary one with the color of the theme. So there, what is
  chosen is an orange box and not a button, and the button that goes on has an orange frame.
- **Closing with changes that are not saved asks first**, and names them. Closing again from that question goes, and the changes wait in the same chat.
  Nothing can ask when VS Code or the chat itself is closed.
- **What was changed for Auto and is hidden by going back to You is neither counted nor saved.**

### By subject

Decided by the owner on 2027-01-01. The sections followed the files of pp-suite, so security was in three places: its level in *Quality*, its
instructions in *Practices*, which went to the chat, and its tool in *Tools*. The panel now has three: **Overview**, **Work** and **Areas**. An area answers
what it must meet, how Claude does it and what it uses.

| Where | What is there | To come |
|---|---|---|
| **Work**: how the work moves | Who leads and its limits; several slices at once; the map of the code | — |
| **Planning** | Size limit of a slice; instructions; the tracker of the team | — |
| **Code** | Instructions; lean code; help while coding | — |
| **Tests** | Cycle, command, whether they are required, mutation testing, its score and a command of the project's own; instructions; tools | — |
| **Interface** | Experience; the command that measures it and the programs allowed for it; instructions for screens; design and capture | The command that opens the app, which nothing in pp-suite records today |
| **Data** | Instructions; looking at the database | — |
| **Security** | Security; Semgrep in the CI; instructions; security review | — |
| **Review** | Code review at the close; instructions; tools | — |
| **Git & CI** | Git; CI; tools | — |
| **Deploy** | Production and its commands; instructions; tools of the cloud | — |
| **Monitoring** | Observability; where errors and alerts come from, with *Try it*; instructions for logs and for errors; tools | — |

- **The map is in Work**, and not in an area: it is drawn from the whole project as slices close, so it shows how the work goes. It is where it is opened too.
- **An area the design does not need goes last**, under *Not in this design yet*. It is never hidden, and a choice in it brings it back.
- **Three parts.** A, built: the areas and the instructions. B, built: [several tools](tools.md#several-tools-for-a-role) for each area, added from what the person has, from the official catalog
  of Claude Code or by hand. C, built: production, and the errors and alerts
  of what is in service, without going to the chat.
- **Left out on purpose:** `test_paths` and `generated_paths`, which are globs of the design that a wrong character would open too much, and what
  the product is (capabilities, components, goals). They change with `/pp-change`.

The [question panel](images/settings-question-panel.png), recommended here on 2026-12-30, was not chosen: the questions stop the work, and
setting up a whole project through them is tiring.

### Two choices first

**Profile** (*How much checking* in the mockups) is a set of starting values.

| Profile | Code review | Experience | Security | Observability | Git |
|---|---|---|---|---|---|
| Light | none | glance | basic | errors | trunk |
| **Basic** (the default) | what pp-suite recommends for this project | same | same | same | same |
| Strict | full | review | strict | logs and metrics | a branch and a pull request per slice |

- Basic **is** the recommendation of `ppc standards`, so there are not two sources of values. Light and Strict start from it: what the project
  does not need stays out, and without a remote there is no pull request.
- A profile never touches tools, skills, MCP servers, plugins, commands, limits, CI, mutation testing or production.
- What you chose yourself stays when you change the profile, and the review shows it apart.
- The cycle is part of the design. Strict suggests *Strict testing*, and adds it only if you press *Add it* in the review.

**Who leads** is You, Auto or Software Factory.

- **You**: you approve each slice before it is built.
- **Auto**: it builds the slices you choose, one after another ([plan](autonomy-plan.md)). It pauses for you to look after every few. It also takes a
  limit: a share of the 5-hour or weekly window with a subscription, or dollars with the API. At the limit it finishes the slice and starts no other.
- **Software Factory**: shown, and off. It needs the independent verifier and the unattended runner, which are not designed yet.

Building several slices at once is a separate block inside Work, off in every profile. Auto does not need it.

## What the research found

| Gap | Answer |
|---|---|
| The guard sees the agent's tool calls, and not what a mod runs. A mod in the project reloads when its file changes, so an agent that edits it could save settings | The guard always refuses the agent's writes to the panel's folder, and `ppc settings --apply` counts as an approval. **This is a barrier, not a security boundary** |
| Nothing says whether a value came from a profile or from a person | An optional `from_profile` on each standard. Without it, the value is the person's |
| In a project that exists already, every value would count as the person's and a profile would change nothing | The panel says "No profile yet", and the review offers "Use the profile's for all" |
| Saving touches several files and can stop half way | One command that writes all or nothing, with the snapshot that `ppc` already uses |
| Another chat changes something while the panel is open | The panel sends the mark of what it read. If it is old, nothing is saved, the values are read again and the draft stays |
| `ppc` cannot see how much of the plan is used | The mod watches it, also with the panel closed, and runs a new `ppc delegate --pause`. Without the mod there is no limit, and the panel says so |
| The use of a plan is personal, and the repository is shared | The limit stays on the person's machine, never in `.sddpp/` |
| Some changes need another step: the CI workflow, a quality attribute (`S03`) | The panel lists what is left after saving |
| The pace changes only from the project's main folder | From the folder of a slice the panel only shows |
| VS Code may not find `ppc`, and the panel may not load (folder not trusted, hooks off, a company policy) | The panel explains the first. For the second, `ppc settings` shows the same in the terminal, and today's commands stay |

## Tasks

| Id | What | Depends on | Status |
|---|---|---|---|
| SET-09 | The decisions and the mockups, in this document | — | done |
| SET-10 | **The trial that decides**: a small panel in a throwaway project, opened by a person in VS Code and in the terminal. Does it load from the project, open while the agent works, keep the draft when the window changes, receive clicks, lists and text, find `ppc`, and read the use of the plan? Can the agent press *Save*? | — | done: [it goes on](settings-spike.md) |
| SET-01 | `ppc settings [--json]`: every setting, its value, where it came from and how it changes. Read only | SET-10 | done |
| SET-11 | The profiles, `from_profile` in the contract, and `ppc settings --apply`, which saves all or nothing | SET-01 | done |
| SET-12 | The guard refuses the agent's `--apply` and its writes to the panel | SET-11 | done |
| SET-05 | The panel, with its six sections, the review and both forms. `ppc init` puts it in the project | SET-11, SET-12 | done |
| SET-07 | Auto in the panel: the slices, the pause and the limits, with `ppc delegate --pause` ([the note below](#the-switch-for-building-without-asking)) | SET-05 | done |
| SET-06 | The tutorial, how it works and the commands | SET-05 | done |

SET-02 (the question panel) is dropped. SET-03 (the pace), SET-04 (the trial) and SET-08 (a section named Tests) are inside SET-05 and SET-10.

If the trial shows that the panel does not open, stops the work or loses the clicks, the work stops and the owner decides again. If only the
use of the plan is missing, the limits are left out. If the agent can press *Save*, the proof goes back to a question in the chat.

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

### Left for later

Software Factory, profiles of your own, limits in tokens, and opening the panel in one section. And these, to see and not to build: the areas
in VS Code, and a list that reaches its limit while a slice is under way. Both parts have tests.

## What must hold

- The agent cannot change a setting without the person's answer, as with the standards today. Test: the guard refuses it.
- What belongs to the design changes only with a change request that the person accepted and a new revision, also from here. `ppc check-git` passes after a save.
- A project that never opens `/pp-settings` works as before.
- A profile never changes what the person chose, nor anything outside its table.
- `ppc settings` shows the same values as the command that owns each one. Test: change each setting through its own command and read it here.
