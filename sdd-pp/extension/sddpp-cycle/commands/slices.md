---
description: "SLICES: plan thin vertical slices from the design (the person approves the list before it is written)"
---

## User input

```text
$ARGUMENTS
```

Optional: capability ids to plan (for example `CAP-002,CAP-003`). Empty means every capability that has no slice yet.

Or debt ids (`DEBT-UI-026,DEBT-MCP-002`), which `ppc next` asks for when open debt has no slice still to be built that touches its
component (a review's findings, for example): plan one `fix` slice for the entries that belong together (a `refactor` slice may not
change tests or behavior), on the component that owns them, with the entries' own words as its `## Behavior` and `## Reproduction`.
Show it to the person as step 3 says for one `fix` slice; once it is written, put it and the entries it pays to them in one question: `ppc ask <slice> --pays DEBT-…,DEBT-…`, said as one
decision. An entry nobody decided yet, and that they did not ask to have fixed, goes first and alone (`ppc ask DEBT-…`).

## What this step is

The design in `.architect/` already says what the system is: capabilities, components, quality targets, decisions and
what it does not do. This step turns it into **slices**: thin cuts that each deliver one behavior of a capability, end to
end through the components that behavior needs. It replaces Spec Kit's `specify`, `plan` and `tasks` for a project that was designed
first; do not run those, and do not write `spec.md`, `plan.md` or `tasks.md`.

## Rules

- **Practices.** Before you start, run `ppc practices --for plan` and work the way it says: it prints how this project, or this
  person, wants each area done (the tests, the code, the screens), or pp-suite's default where nobody wrote one. It decides **how**
  the work is done. It does not remove what protects it: where it contradicts a rule of this skill, an approval, a locked test, the
  test policy, the cycle or the budget, keep the rule, follow the rest, and say so in one line. A practice marked personal is for you
  to follow: never copy its text into the repository, a commit or an audit.
- `.architect/` is read-only. Write only `.sddpp/slices/SL-NNN-<slug>.md`. If the design is wrong or silent about
  something you need, stop and open a change request (`ppc change-request`); do not decide it yourself.
- **Never by layer.** No "data layer, then server, then page", and no setup or foundational phase: the skeleton is the
  only slice that exists for infrastructure, and anything else a slice needs is built inside that slice. Do not follow
  the phases of Spec Kit's tasks template.
- **The first slice is the skeleton** (`type: skeleton`): the thinnest system that runs end to end through every
  component and shows it answers. Then the `feature` slices, each with `capability`, in the order the practice gives.
- **Observable means where the capability's user meets it.** The design says where that is: the components that list the
  capability in `justified_by`. A capability justified in the interface is observed on its screen; one that lives in the
  command line, through its command; an integration, through its API. Neither a test nor a command stands in for a
  screen the design calls for, and a screen is not added where the design has none.
- **Each capability opens end to end.** Its first slice runs through every component that lists it, at its thinnest
  (one case, the plainest input); later slices of it thicken it. `ppc validate` warns when it does not (`W07`).
- **A slice on the interface names its screens.** When `.architect/ui.md` exists, every work slice that touches a
  `frontend` component lists in `screens` the screens it builds to (`SCR-NN`); it is built to their approved mockups.
  Its criteria cover the states those screens list (loading, empty, error, not only ready) and, when a criterion is about
  contrast or another measured quality, every case the interface document lists, not one example. `ppc validate` warns
  on a slice that names none (`U06`). If the design has a frontend and no `ui.md`, say so and suggest `/pp-design ui`
  first.
- **A dependency is code or data.** B depends on A only when B cannot be built or tested without what A builds. Wanting A
  first is an order, not a dependency: say it in the order, not in `depends_on`, because `ppc` will not start a slice
  whose dependencies are unfinished. `ppc validate` warns on a dependency between slices that share no component (`W08`).
- **Size.** A slice's hand-written production code must fit `budgets.max_slice_production_lines` in the blueprint. Estimate
  it per acceptance criterion (the files each one needs: store, API, screen, styles in both themes, keyboard use) and write
  the total in the frontmatter as `estimate: { production_lines: <n>, basis: "<per criterion>" }`, for example
  `basis: "AC-1 store ~80, AC-2 three API methods ~60, AC-3 the toolbar ~150"`. Tests do not count. If the total passes the
  budget, split by behavior before showing the list: `ppc validate` warns on it (`B02`), and the slice card and its
  approval say so to the person. If it cannot be split without leaving a half nobody can see working, say so in the list:
  the person decides, before approving it, knowing its close will need an exception. At most 5 acceptance criteria per slice.
- **Say which slices are high risk, and why.** A slice whose fault would hurt someone more than the others gets
  `risk: { of: [<what>], reason: "<what goes wrong for someone>" }`, with `of` from `money`, `permissions`, `personal-data`,
  `data-loss` (it deletes or overwrites what cannot be made again) and `calculations` (a number people act on: a dose, a tax, a grade).
  The reason names the harm, in the person's words: "a card charged twice", not "touches payments". Mark it for what this slice does,
  not for the subject of the product: a page that lists the invoices of a payments product moves no money. If nearly every slice ends
  up marked, the mark says nothing: keep the ones whose fault you could not undo. Show the mark and its reason in the list; the person
  approves it with the slice, and there is no separate question. `ppc ask` then recommends the strict cycle for it, and `/pp-audit`
  offers mutation testing before it closes. With the first one of a project, `ppc next` asks once whether the project measures its tests
  (`ppc ask mutation`): put it to the person after the plan is approved, not before.
- **A slice that shows or changes what belongs to a user gets a permission criterion**: someone who is signed in and is not its
  owner asks for it and does not get it. Write it with two named people and one thing, so its test can be written from it: "Given an
  order of Luis, when Ana asks for it by its address, then she is told it does not exist and nothing of it is shown". Cover each way in
  this slice adds (read, change, delete, a list, a file), in one criterion when they share the check. Without it, tests that all sign in as the
  owner pass while anyone can read everyone's data. It does not apply when the design has one user, or data that is public by design:
  say which when you leave it out. If the design does not say who may see what, that is a change request, not a guess.
- **Every capability gets a slice, and every quality attribute is referenced by one** that delivers or checks it. Plan every
  capability, also the ones a later phase will build: a slice stays `planned` until a person approves it, so it costs nothing
  to wait, and `T06` asks only that a live slice exists. Approve and start only the ones to build now.
- **A standard that needs setup gets a slice.** `ppc standards` lists what the person decided. If `ci` is adopted on GitHub
  or GitLab, or `observability` is adopted, and nothing in the project does it yet, plan that work as a slice like any other,
  on the component that owns it, after the skeleton. If no component of the design can own it, that is a change request.
- Mark a criterion `audience: system` when nobody who uses the thing could see it being met (CI, the build, an internal check).
  Without the field it is shown to the person who looks at the slice and to whoever tries it, so do not mark one just because
  it is technical: mark it when a person could never see it.
- Do not invent features. If a capability is too vague to write a testable criterion, stop and ask the
  person one question; do not guess.
- Every `skeleton`, `feature` and `fix` slice has a `## Out of scope` section: the nearby things this slice does **not**
  do, drawn from the blueprint's non-goals that sit close to it and from the neighbouring slices.
- **A `fix` slice carries its bug.** Besides `## Behavior` (the symptom, in the words of whoever saw it, with a link to the
  issue if there is one) and `## Out of scope`, it has a `## Reproduction` section with three lines: `Severity:` (`critical`,
  `high`, `medium` or `low`, with the reason in a few words: who is hit, how often, whether data is at risk), `Seen by:` (who
  or what found it) and `How to reproduce:` (the steps, or the test that already fails). If the bug has not been reproduced,
  write `not reproduced yet` there; do not invent steps. `ppc validate` warns (`W12`) on a fix still to be built without the section or
  one of its lines. The first criterion is the one the reproducing test checks.
- New slices are `status: planned`. Never write `approved_by`, `phase`, `red_approved_by`, `mode` or any decision field.
  Do not write debt.

## When the person decides

Approving a slice, its red tests or a screen's mockup, accepting or rejecting a change request, deciding a debt entry or a standard (security, observability, git, CI), an exception to the
budget, the mutation score or tests that fail, and saying they read what changed in the design are the person's decisions. Never give them
a command to type in a terminal. Instead:

1. Run `ppc show <id>` and say in your own words what it is and what each choice means. Write every file they should
   read as a link, `[path](path)`. If the card ends with a `Map:` line, give that link and say in a line which components the
   decision touches, so they can see it there before choosing.
2. Run `ppc ask <id>` (for an exception: `ppc ask <slice> --budget-reason "<the reason you propose>"`, or
   `--mutation-reason`, `--tests-reason`) and ask exactly that question with the AskUserQuestion tool: the same options in the same order,
   without an `answers` field. You may put the words in the person's language; everything after the last ` — ` stays as
   printed. Before the panel, say in one line per option what happens if they pick it. For a debt entry that a planned
   slice touching its component should pay, add `--pay-in <that slice>`: debt left open with no slice to pay it is
   forgotten. When a slice's card says "Ask before approving it", put each entry it names to them (`ppc ask DEBT-… --pay-in
   <slice>`) before the slice's own approval. For debt they already said to fix, and a slice planned to pay it, do not ask twice:
   `ppc ask <slice> --pays DEBT-…,DEBT-…` is one question for both.
3. Run the command of the option they picked, exactly, right away, before anything else: an answer is good for 30
   minutes, once. For any other answer, run no approval. Only if the guard refuses
   the command, say so and give them the command to run themselves.
4. What that command wrote stays uncommitted: a decision gets no commit of its own. It goes with the records of the slice, in the
   one commit that closes it; a change request goes with the design revision that carries it out.

## Steps

1. Run `ppc contract` (where the slice schema and a worked example are) and `ppc validate . --design`. If additions are
   still undecided, stop: the person must decide them first (`ppc decide-addition`), or the plan is built on things
   they may cut.
2. Read `.architect/blueprint.yaml`, `.architect/architecture.md` and the decisions. List `.sddpp/slices/` to see what
   exists and which ids are taken.
3. **Show the person the list before writing any file**: a table with id, title, type, capability, components,
   `depends_on`, why it depends (what code or data it needs from each), its risk with the reason when it is high, and why this order. Before showing it, check every
   row against the rules above: a capability's first slice reaches all its components or is a spike, and every dependency
   has a reason. Say what you left out and why. Ask whether to write them. Planning is where scope is set, so this is a
   decision for a person.
   **One `fix` slice alone needs no question here.** Show its row and what it leaves out, write it, and go on to the question
   that approves it (step 7): that one already decides the same thing, and asking twice makes the person read it twice. If they
   want to change something there, rewrite the file and ask again.
4. When they agree, write each slice file with the frontmatter that `slice.schema.json` defines (`id`, `title`, `type`,
   `status: planned`, `blueprint_revision` = the blueprint's current `revision`, `capability`, `quality_attributes`,
   `components`, `depends_on`, `acceptance`, `screens` when it touches the interface, and `risk` when it is high), then `## Behavior` (two to
   four sentences) and `## Out of scope`.
5. Run `ppc validate .` and fix every error. Read the warnings: fix the ones your files caused (a `W07` or `W08` on a
   slice you wrote is one of them), report the others.
6. Run `ppc overview` and report: the slices, the order, what is left for later. Commit the slice files together, once:
   `chore(plan): <what was planned>`.
7. The next step is the person's: approving the slice they want to start first. Put it to them (`ppc ask <its id>`, see
   **When the person decides**).
