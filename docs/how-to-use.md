# How to use it

You want to sell tickets for your own concerts. You have an idea, a laptop and Claude Code.

This guide takes that idea to a working shop in 14 steps: the design, the screens, the payment, a bug, a change of mind and two
slices built at once. At each step you see what to type, what comes back and what to choose.

<p align="center">
  <img src="images/how-shop.png" width="820" alt="Four screens of the finished ticket shop on a phone: the list of concerts, one concert with its order form, the payment page and the confirmation.">
</p>

*The shop is fictional and its payments are pretend. The sessions are real: the screenshots come from building it, and the owner's
part was played for this guide.*

Follow it in order the first time; later, jump to the step you need.

| Part | Steps |
|---|---|
| **Prepare** | [1. Install pp-suite](#step-1-install-pp-suite) |
| **Design** | [2. Tell your idea](#step-2-tell-your-idea) · [3. Keep what you asked for](#step-3-keep-what-you-asked-for) · [4. Approve the screens](#step-4-approve-the-screens) · [5. Choose the rules and the tools](#step-5-choose-the-rules-and-the-tools) |
| **Build** | [6. Split it into slices](#step-6-split-it-into-slices) · [7. Build the first one](#step-7-build-the-first-one) · [8. Close it and decide the debt](#step-8-close-it-and-decide-the-debt) · [9. Change the design](#step-9-change-the-design) |
| **Live with it** | [10. Come back after a pause](#step-10-come-back-after-a-pause) · [11. Fix a bug](#step-11-fix-a-bug) · [12. Work your way](#step-12-work-your-way) · [13. Build several slices at once](#step-13-build-several-slices-at-once) · [14. Ask if it can go live](#step-14-ask-if-it-can-go-live) |
| **When you need it** | [What to say, and when](#what-to-say-and-when) · [When something gets stuck](#when-something-gets-stuck) · [Commands at a glance](#commands-at-a-glance) · [Costs and limits](#costs-and-limits) |

```mermaid
flowchart LR
    I[Your idea] --> D[Design<br/>steps 2 to 5]
    D --> S[Slices<br/>step 6]
    S --> B[Build and close one<br/>steps 7 and 8]
    B -->|next slice| S
    B -->|last one| R{Can it go live?<br/>step 14}
    B -.->|the design is wrong| C[You decide the change<br/>step 9]
    C -.-> B
```

**Two words to know.** A **slice** is a small piece of the product that works from end to end, such as "add a concert". The **panel**
is the box where Claude Code asks you to choose. Most of your work here is reading a panel and picking an option.

**One command is enough: `/pp`.** It looks at the project and runs the right one for you. Where a step has its own command, you will
find it under **By name**, for when you want that and nothing else. They are all in [commands at a glance](#commands-at-a-glance).

---

## Prepare

### Step 1. Install pp-suite

**What happens.** pp-suite checks your machine and adds its files to your project.

**What you need.** [Claude Code](https://code.claude.com), Node 22 or later, Python 3, git,
[Spec Kit](https://github.com/github/spec-kit) v1.5.0 and [The Architect](https://github.com/soyenriquerocha/the-architect), which runs
the design interview.

**What you do.** Create the project and commit it. Then, from your clone of pp-suite, ask what is missing:

```bash
node tools/ppc/bin/ppc.mjs init ~/ticket-shop                  # only reports
node tools/ppc/bin/ppc.mjs init ~/ticket-shop --apply --shim   # sets it up and puts `ppc` on your PATH
```

Read the first report before you run the second command. `--apply` refuses a project with uncommitted changes, so that everything it
adds shows up as a diff you can read and undo. If Spec Kit is missing, the report prints the command that installs it.

**How you know it went well.** The report ends with `none: the project is set up`. Commit what it added, open Claude Code in your
project and type:

```
/pp
```

With no design yet, it answers that the next step is yours: `/architect`.

**Underneath:** [what it adds to your project](how-it-works.md#what-it-adds-to-your-project)

---

## Design

### Step 2. Tell your idea

**What happens.** The Architect interviews you and writes a blueprint: what you are building, with what, and what is left out.

**What you do.** Say it as you would to a person. No technical words are needed:

```
/architect I want a small website to sell tickets for concerts. People see the concert,
choose how many tickets, pay by card and get them by email. I'm one person, it runs on
one machine, and I want to keep it simple.
```

**What you see.** A few questions at a time, each with a recommendation and its reason. For the shop there were three rounds:

| It asked | The owner answered |
|---|---|
| Whose concerts are they, and how big? | Only mine. 300 places at most, no numbered seats |
| How do you check tickets at the door? (It recommended QR codes) | A printed list is enough |
| Where does it run, and how do you charge? | On my laptop, with a pretend payment page for now |

**What to choose.** Answer the simplest thing that would work. Look at the second row: the recommendation was good, and the owner still
chose less. Everything you accept here gets built, tested and maintained.

**How you know it went well.** You get a file, here `blueprints/ticket-shop-blueprint.md`, and a list of **what the agent chose without
asking you**. Read that list. For the shop it had the site in English and a limit of 10 tickets per order.

**Underneath:** [what a design contains](how-it-works.md#what-a-design-contains)

### Step 3. Keep what you asked for

**What happens.** The agent turns your interview into a design. Along the way it adds things you never mentioned, and it lists them
for you.

**What you do.** Type `/pp` and the path of the file the interview wrote:

```
/pp blueprints/ticket-shop-blueprint.md
```

**What you see.** Each addition, with the agent's recommendation:

<p align="center">
  <img src="images/how-additions.png" width="760" alt="A table with eight additions the owner did not ask for, each with the agent's recommendation to keep it or cut it.">
</p>

**What to choose.** Ask of each one: *would I miss it?* The shop kept the limit of 10 tickets per order. It cut the Cancel button,
because held places free themselves after 30 minutes. A cut is not forever: ask for it later as a design change
([step 9](#step-9-change-the-design)).

One sentence settles all eight:

```
accept, and keep ADD-001
```

**How you know it went well.** The agent says the cuts are applied and offers to go on to the screens.

**By name.** `/pp-design blueprints/ticket-shop-blueprint.md` makes the design, and `/pp-design cuts` applies the cuts. `ppc additions` lists
what was kept and why.

**Underneath:** [why additions are flagged](how-it-works.md#why-additions-are-flagged)

### Step 4. Approve the screens

**What happens.** You agree on how it looks before there is any code. The agent draws one page per screen, which you open in your browser.
A project with no screens skips this step.

**What you do.** `/pp` brings you here. To start it yourself, type `/pp-design ui`.

**What you see.** First, four questions about the look:

<p align="center">
  <img src="images/how-screens-question.png" width="760" alt="A panel asks how the shop should feel: plain and calm, gig poster, or warm and friendly.">
</p>

Then the screens, with their errors drawn too: sold out, card declined, page not found.

<p align="center">
  <img src="images/how-mockups.png" width="820" alt="The four approved mockups at phone size: concerts and one concert on yellow, payment and confirmation on white.">
</p>

**What to choose.** Give one concrete reference. The owner wrote "printed concert posters: huge type, two colours, no photos". Then
open each page and correct what you see:

```
I like the posters. Two changes: use a light background on the payment and confirmation
pages, the yellow is tiring there; and write prices the Spanish way, 18,50 €.
```

When you like a screen, pick **Yes, approve it**. If you pick **I want to change something**, nothing is decided and it is redone.

**How you know it went well.** Every screen is approved. From now on, each slice with a screen is compared with its mockup.

**Underneath:** [why the screens come before the code](how-it-works.md#why-the-screens-come-before-the-code)

### Step 5. Choose the rules and the tools

**What happens.** You decide, once, how careful the project has to be.

**What you see.** One panel with six rules, each with a recommendation made from your design. For the shop:

| Rule | Recommended | In plain words |
|---|---|---|
| Security | basic | No secrets in the project, and everything typed by a visitor is checked |
| Observability | errors | A failure leaves enough information to find its cause |
| Git | trunk | One main line of history |
| CI (checks that run when you upload code) | later | There is nowhere to upload it yet |
| Experience | review | Someone looks at the result as a user would |
| Code review | light | A quick search for bugs before each slice closes |

**What to choose.** **Take the recommendations** if you are not sure: each one can be changed later. **One by one** lets you decide
them separately. **Not yet** leaves them waiting.

**If your project is on GitHub,** you can choose one branch and one pull request per slice in Git. The agent then opens each pull request and
gets its checks green; [step 8](#if-your-project-uses-pull-requests) shows how it goes.

Later, a second panel offers **tools**: skills you already have for design, security or screenshots. pp-suite installs nothing for
you. "Not needed" is a good answer for a small project.

**How you know it went well.** The decisions are written in `.sddpp/standards.yaml`. Before you go on, ask for `commit and merge`, so
that the design is saved in git.

**All in one place.** Type `/pp-settings` to see every rule, tool and limit in a panel beside the chat. You can open it while Claude works.

<p align="center">
  <img src="images/settings/panel-overview.png" width="560" alt="The settings panel in a terminal: the three profiles, who leads, and the state of each section.">
</p>

Choose **Light**, **Basic** or **Strict** to set the rules together. Basic is what pp-suite recommends for your design. What you chose yourself
stays as it is, unless you say otherwise. Nothing changes until you press *Review and save*, which shows what each value was and what it will be.
**Areas** has one place for each subject, such as Tests or Security: what it must meet, your own instructions for Claude, and the tools it uses.
The cycle and the size limit of a slice are there too. They are part of the design, so the review also asks whether the slices already planned still fit.
If the panel does not open, `ppc settings` prints the same in a terminal.

**By name.** `/pp-standards` decides the rules, and `/pp-standards security` only that one. `/pp-tools` does the same with the tools, and
`/pp-tools ui-design` with one of them. To read what was decided: `ppc standards` and `ppc tools`.

**Underneath:** [what holds a rule up](how-it-works.md#what-holds-a-rule-up)

---

## Build

### Step 6. Split it into slices

**What happens.** The agent splits the design into slices and shows you the list **before it writes anything**.

**What you do.** Type `/pp`. For the shop it proposed 11 slices, each with what it does, what it needs first and its size.

**What to choose.** This is the moment to change the order. Say what you want to be able to try first:

<p align="center">
  <img src="images/how-slice-order.png" width="760" alt="The panel that asks whether to write the 11 slices, with the owner's own answer typed in: try a purchase as soon as possible.">
</p>

The agent moved the purchase forward and kept what each slice needs before it.

Then it asks you to approve **one slice at a time**. Read its card first:

```
$ ppc show SL-001
SL-001  Start the site and see the empty concert list
  Does:            The thinnest path through every component [...]
  Does not:
      - Adding concerts and listing them (SL-002, SL-003).
      - Deployment, a domain, HTTPS and a health check address (non-goals).
  Checked by:
      - AC-1: Given a fresh copy of the project, when the organiser runs npm start and opens / on 127.0.0.1,
        then the page says "No concerts on sale right now." [...]
```

**Read "Does not" first.** It is where you find out that something you expected is not coming yet.

**How you know it went well.** `ppc next` names the first slice and says it waits for your approval.

**By name.** `/pp-plan` plans everything that has no slice yet, and `/pp-plan CAP-002` only that capability of the design. If a slice sounds
vague, `/pp-check clarify SL-004` asks you what is unclear before it is built. `/pp-check analyze` looks for contradictions in the whole
plan and changes nothing.

**Underneath:** [why vertical slices](how-it-works.md#why-vertical-slices)

### Step 7. Build the first one

**What happens.** You approve the slice, and the agent writes the code and its tests, runs them, opens the real app and reviews its
own work.

**What you do.** Pick **Yes, approve it** and wait. Each slice of the shop took a few minutes.

**What you see.** Short progress lines, and sometimes a question. This one is common:

<p align="center">
  <img src="images/how-size.png" width="760" alt="A panel says the slice can close only with an exception to the size budget, gives the reason and asks whether to record it.">
</p>

Each slice has a limit of 200 lines of production code, so that you can review it. Tests and
documentation do not count. Going over is not forbidden, but it needs your yes.

**What to choose.** Accept if the slice is one single thing and splitting it would leave halves that do nothing. Say no if the reason
mixes two features. In the shop, 3 of 12 slices went over.

**How you know it went well.** The agent says the slice is closed, with its tests, its size and the files to read first. Then it stops.
**The next slice waits for your next `/pp`.**

**By name.** `/pp-build` writes the code and the tests of the slice in progress. `/pp-check converge` compares the result with what the slice
promised: what is missing, and what nobody asked for. `ppc status` says which slice is in progress.

**Underneath:** [one loop, not a team of agents](how-it-works.md#one-loop-not-a-team-of-agents)

### Step 8. Close it and decide the debt

**What happens.** Before it closes a slice, the agent writes down what it found and did not fix. You decide what happens with it.

**What you see.** A panel with the problem, what waiting costs and when it falls due:

<p align="center">
  <img src="images/how-debt.png" width="760" alt="A panel asks what to do with a technical debt entry: pay it in SL-007, live with it, drop it, or not yet.">
</p>

**What to choose.**

| Option | Choose it when |
|---|---|
| **Pay it in SL-007** | It is worth fixing, and a slice that is coming touches the same place |
| **Live with it** | It is real, and fixing it is not worth it |
| **Drop it** | It was not a real problem |
| **Not yet** | You need to know more |

The shop paid it in SL-007, and the close of that slice says so.

**Bug or debt?** If something does not do what it should today, it is a **bug**: go to [step 11](#step-11-fix-a-bug). If it works today and
will cost you later, it is **debt**.

**How you know it went well.** The entry has a decision, and `ppc overview` counts it.

#### If your project uses pull requests

Skip this if you kept the recommended Git rule, one main line. The shop did, so this part has no screenshots.

If you chose **a pull request per slice** in [step 5](#step-5-choose-the-rules-and-the-tools), the close has two more moments:

| When | The agent | You |
|---|---|---|
| **Before it closes** | Uploads the branch, opens the pull request as a draft and waits for its checks. If one fails, it fixes the code, never the test | Nothing, unless it stops |
| **After it closes** | Puts the record of the slice in the pull request, and asks whether to merge it | Read it on GitHub and choose **Yes, merge it** or **Not yet** |

It stops and tells you when three tries did not get the checks green, when a test or the checks themselves are what is wrong, or when there
is a conflict with the main branch. **It never merges without your yes.** The next slice starts once this one is merged.

**What you need.** The project on GitHub, and its command line tool, `gh`, signed in. On GitLab it is `glab`.

**If you close the chat in the middle,** type `/pp`: it goes back to the pull request. To go back to it by name: `/pp-pr SL-004`.

This is new. It was seen in [real sessions of one pilot project](operations.md#pp-pr-in-real-sessions); not yet with a conflict, with comments from other people or on GitLab.

**By name.** `/pp-audit` writes the record of the slice and closes it. `ppc show DEBT-WEB-001` explains one debt in plain words.

**Underneath:** [the difference between a bug and a debt](how-it-works.md#the-difference-between-a-bug-and-a-debt) and
[why the pull request opens first](how-it-works.md#why-the-pull-request-opens-before-the-close)

### Step 9. Change the design

**What happens.** You or the agent find that the design is wrong. The work stops, the change is proposed, and you decide.

In the shop, the owner was reading some tests and saw that the log printed the full address of each order. Anyone with that address
could open the order and see the buyer's email.

**What you do.** Say what you saw, why it matters and what you want instead:

```
One change: the lines for /pay and /orders print the whole address, and whoever has that
address can open the order and see the buyer's email. Print only the first 6 characters
of that code.
```

**What you see.** The agent could have changed the test. The design said something else, so it asked:

<p align="center">
  <img src="images/ask-panel.png" width="760" alt="The agent explains that the request changes the design and opens CR-0004, with the options to accept it, reject it or decide later.">
</p>

**What to choose.** **Yes** changes the design, and the work goes on. **No** leaves it as it is. **Not yet** keeps the question open.

After a yes, a second question asks whether the slices already planned still fit. Read what changed and confirm.

**How you know it went well.** The design has a new revision number, and the change is in `.sddpp/change-requests/` with its reason.

**By name.** `/pp-change CR-0004` carries out a change you already accepted. `ppc show CR-0004` shows what it says.

**Underneath:** [firm, not frozen](how-it-works.md#firm-not-frozen)

---

## Live with it

### Step 10. Come back after a pause

**What happens.** You close everything and come back another day. The state of the work is in your files, not in the chat.

**What you do.** Open Claude Code and type `/pp`. Or ask without the agent:

<p align="center">
  <img src="images/how-next.png" width="760" alt="The output of ppc next: SL-004 is the next slice, it waits for a person, and the slices that are blocked are listed.">
</p>

That screenshot is from a real interruption: the computer restarted while the shop was being built. A new session went on from the
next slice.

Type `/clear` after each slice closes. A clean conversation costs less, and the state is in your files.

**Before `/clear`, one warning.** What was only said in the chat is lost. In the shop, the agent promised to open a design change,
the chat was cleared, and the promise went with it. If something is pending, ask for it to be recorded first.

**How you know it went well.** `/pp` proposes the same next step you remember. `ppc inbox` lists what waits for you.

**Underneath:** [where the state lives](how-it-works.md#where-the-state-lives)

### Step 11. Fix a bug

**What happens.** You report it in your own words. The agent reproduces it before it proposes anything.

**What you do.** Say **what you did, what happened and what should have happened**:

<p align="center">
  <img src="images/how-bug.png" width="760" alt="The owner reports that a concert dated 2017 is accepted and never shown. The agent reproduces it and opens CR-0003.">
</p>

**What to choose.** It depends on what the agent finds, and it tells you:

| What it finds | What it asks |
|---|---|
| The code does not do what the design says | To plan the fix |
| The design never said what should happen | First to change the design, then to plan the fix |

This was the second case. It took four clicks: accept the change, confirm that the other slices still fit, write the fix and start it.
Since then, a single fix is written without asking, so it takes three. The fix was 6 lines.

**How you know it went well.** Git shows two commits: first a test that fails because of the bug, then the code that makes it pass.

**Underneath:** [why the test comes first](how-it-works.md#why-the-test-comes-first)

### Step 12. Work your way

**What happens.** You change how the agent works, without repeating it in every prompt.

**What you do.** Say it in the chat:

```
From now on I want to read the tests before any code is written, and I want the test
names to read like sentences a buyer would say.
```

**What you see.** It asks how far the rule goes, and then writes it down:

<p align="center">
  <img src="images/how-practice.png" width="760" alt="A panel asks where the practice applies: for this project, for me in every project, or just this time.">
</p>

From then on, the shop's tests had names like "I'm told there's nothing here, and shown the way to all concerts, when what I open
doesn't exist".

**A practice is an instruction, not a lock.** When you need a lock, ask for the **strict cycle** for that slice:

```
/pp Build SL-007 in the strict cycle, I want the tests locked while you write the code.
```

The agent writes the tests and stops. You read them and approve them, and it cannot change them while it writes the code:

<p align="center">
  <img src="images/how-tests.png" width="760" alt="A panel asks whether the tests of SL-007 say what the owner wants, and says they are locked once approved.">
</p>

**What to choose.** Use strict where a mistake is expensive: payments, permissions, personal data. Keep the normal cycle for the rest.

**How you know it went well.** The slice's card names the practice, and `ppc practices` says which file is in force. Delete the file to
go back.

**By name.** `/pp-practices tests` changes one kind of work, and `ppc practices tests` prints what is in force. The strict cycle has three
commands: `/pp-red` writes the tests, `/pp-green` writes the code that passes them, and `/pp-refactor` tidies it with the tests still
locked.

**Underneath:** [two cycles](how-it-works.md#two-cycles-light-and-strict) and [practices](how-it-works.md#practices)

**To be asked less.** Once you have read several slices, you can let it build them one after another. Say it in the chat:

```
Build the next four slices without asking me before each one.
```

It explains first what it will not ask, what it still asks and the risk, and then asks how often to stop so that you can look. Nothing starts
before you choose. It never deploys, changes the design or merges a pull request that way, and it stops by itself when a slice closes with new
dependencies, failing tests or debt that matters. Small debt is written down without asking, and you decide on all of it in one question when it
stops or ends. To end it, say "stop". It is off unless you ask. With several folders (step 13) it is the same list: they
start without asking, and the stop counts what is built in all of them.

### Step 13. Build several slices at once

**What happens.** Two or three chats work at the same time, each in its own folder. You create the folders and join the work; pp-suite
keeps two chats from building the same slice. If one slice at a time is enough for you, skip this step.

**Or let pp-suite do part of it.** Ask the chat to change the pace with `ppc ask pace`, and choose in the question panel:

| Pace | pp-suite | You |
|---|---|---|
| **Manual** (the default) | Keeps two chats from building the same slice | Make the folders, open the chats, join the work and decide |
| **Assisted** | Also proposes the slices, makes the folders and joins what is closed | Open the chats and decide |
| **Automatic** | Also launches the chats | Decide |

The automatic pace asks how much a run may spend, and launches nothing without that figure. It works with light slices only. When a slice
conflicts, fails or asks something, its folder stays, you get the reason, and the others go on. Nothing is pushed. To stop it, say so, or
run `ppc parallel stop`. In [two trials](parallel-plan.md#par-34-the-final-trial) with very small slices, a chat cost between 0.19 and 0.41
USD; expect more with real ones.

The rest of this step is the manual pace.

**What you do.** Choose slices that touch different parts, and commit what is pending: a new folder starts from a commit. Start with
two, because every chat stops to ask you things. `ppc next` lists what is ready.

**1. Make a folder for each slice.** Keep the first folder on the main branch and build in the others, so that each slice can receive what
another one finished:

```bash
git worktree add ../ticket-shop-SL-008 -b slice/SL-008 main
git worktree add ../ticket-shop-SL-011 -b slice/SL-011 main
```

**2. Bring what git leaves out.** Tests can fail in a new folder for this reason alone:

| Missing | What to do |
|---|---|
| Dependencies (`node_modules`, `.venv`) | Install them in the new folder, for example with `npm ci` |
| `.env` and other ignored settings | Copy them |
| Large ignored files, such as models or test data | Link them: `ln -s <first folder>/data/models data/models`. If `git status` shows the link, remove it before the slice closes |

**3. Open one chat in each folder,** each in its own window, and name the slice: `/pp SL-008` in one, `/pp SL-011` in the other. Two chats
in one window share a folder, and the second one would find the first one's slice.

**4. Join each slice as soon as it closes,** from the first folder. The next one to close then brings it in and tests with it:

```bash
git merge --no-ff slice/SL-008
ppc check-git
```

If your project uses [pull requests](#if-your-project-uses-pull-requests), do not merge here: say yes to the merge in the slice's own chat, and
then run `git pull` in the first folder, so that the other slices can bring it in.

**5. Remove its folder.** Look at the screenshots of the real app first, in `.sddpp/ui-checks/`: they are not in git, and they go with the
folder without a warning.

```bash
git worktree remove ../ticket-shop-SL-008
git branch -d slice/SL-008
```

**What to expect.** Before it closes, a slice brings in what the others finished and runs all the tests. If git finds a conflict, the
agent settles it only in the generated map (`.sddpp/map/map.md`). For any other file it stops and tells you.

The shop built SL-008 (messages in the form) and SL-011 (the door list) together, with one extra folder instead of two. Git found no conflict
in the code, and **two tests still broke**: one slice had changed a function the other one used. The agent fixed its test setup and showed
it to the owner.

**Or let it go on alone, one after another.** In `/pp-settings`, *Work*, choose **Auto**, then the slices, from 2 to 10. Say how often it pauses for you to
look. You can also give it a limit: a share of your plan's 5-hour window or week, or dollars. At the limit it finishes the slice, starts no
other, and `/pp` asks you whether to go on. *Stop* in the panel, or "stop" in the chat, ends it at any time. Auto never deploys, and it still asks you
about design changes.

<p align="center">
  <img src="images/settings/panel-auto.png" width="560" alt="The Work section with Auto chosen: three slices, a pause after every two, and limits of 90% and 80% of the plan.">
</p>

**What the folders share.** The ports, a local database, the clipboard and the screen are the same for all of them. So is `git stash`: a chat
can see and drop what another one saved.

**If the design changes meanwhile.** Change it in one folder only, and commit it to the main branch. A slice open in another folder receives
the change when it brings the main branch in, and you confirm it there. If the change touches what that slice is building, close the slice
first. The shop met a conflict here; pp-suite was changed, and a later trial with two real chats showed the fix working.

**How you know it went well.** All the tests pass on the main branch, and `ppc check-git` reports 0 errors.

**With `claude --worktree`.** It also makes the folder, but it starts from the branch on the remote. If you have closed slices you have not
pushed, use the command above, or set `worktree.baseRef` to `head` in Claude Code's settings. A `.worktreeinclude` file copies ignored
files for you, but only into the folders Claude Code makes.

**Underneath:** [one session, one state](how-it-works.md#one-session-one-state)

### Step 14. Ask if it can go live

**What happens.** One command tells you what is left before real people use it.

**What you do.** Grade the code with `/pp-maturity all`, and then ask:

```bash
ppc release-check
```

**What you see.** The shop, with its 12 slices finished:

<p align="center">
  <img src="images/how-release-check.png" width="760" alt="The output of ppc release-check: features, bugs, debt, tests and contract pass; code maturity is still to settle.">
</p>

**What to choose.** Settle every ✗, or decide knowingly to go on without it. Then read "Worth a look". It names the debt you left open and
when it falls due: `DEBT-WEB-004` says "before the site is put online", so this is its moment.

**How you know it went well.** There is nothing left to settle, and you have checked by yourself the last list: backups, servers,
permissions, real load and legal duties. pp-suite does not look at those.

**Putting it in service.** Optional. Say in the chat how your project is deployed (or ask Claude to propose it from what the project has): it is
kept as the [production rule](standards.md#production-the-optional-standard). From then on `/pp` tells you which closed slices are not in
service yet, and `/pp-release` takes them there: it checks first, **you click**, it looks at the errors after, and if something is wrong it
offers to go back before looking for the cause. This is new: it has made [one deploy of a pilot project](operations.md#pp-release-in-real-sessions), on one laptop.

**By name.** `/pp-maturity database` grades one part, and `ppc maturity` shows the grades. To have the whole product judged as a user would
see it, ask for a review in the chat: you choose how it is done, and `/pp-experience` carries it out. `ppc map` draws the project as a
picture, in `.sddpp/map/map.md`.

**Underneath:** [what the release check does not know](how-it-works.md#what-the-release-check-does-not-know)

---

## What to say, and when

You do not need to know the commands to give good instructions. **Say what should happen, not how to program it.**

| Instead of | Say |
|---|---|
| "Fix the payment" | "If I pay twice for the same order, charge me once" |
| "Make it look modern" | "Printed concert posters: huge type, two colours, no photos" |
| "Improve the tests" | "I want to read the tests before any code is written" |
| "Add validation" | "Refuse a date that has already passed, and tell me why" |
| "Do the next thing" | `/pp`, or `/pp SL-008` for one in particular |

### 1. You want to plan the look: UI, UX and the design system

**Do it in step 4, before the slices exist.** It is the cheapest moment: you correct a page, not code. Bring four things:

1. **How it should feel**, in two or three words.
2. **Where it is used first**, a phone or a laptop.
3. **One reference** you like: a site, an app or a printed poster.
4. **What must never happen**, such as "no pop-ups" or "readable by someone who does not see well".

The answers become `.architect/ui.md`, which is your design system: colours, type, sizes, states and accessibility. You can work on one
part at a time: `/pp-design ui dark mode`, or `/pp-design ui navigation`.

Once there are slices, a change to the look is a design change: say it, and decide it in the panel as in [step 9](#step-9-change-the-design).

### 2. You want to choose the order of the slices

**Say it when you see the list, before you accept it.** Name what you want to try first, and let the agent work out the rest:

```
I want to try a purchase as soon as possible. Error pages and the door list come later.
```

Good reasons to move a slice up: it is what your users came for, or it is the part you are least sure about. "I want it earlier" is an
order. "It cannot work without the other" is a dependency, and only that should block a slice.

To plan like this every time, say so: "always plan the riskiest part first". That is a [practice](practices.md).

### 3. You already planned it, and you change your mind

Say it at any moment. What happens depends on how far it has gone, and the agent works it out:

| Where it is | What happens |
|---|---|
| **The list is not written yet** | It is redone |
| **The slice waits for your approval** | Pick "I want to change something". If the design does not cover it, a change request comes first |
| **The slice is being built** | It pauses if the design has to change, and goes on when you decide |
| **It is already built** | A new slice changes it |

In the shop, SL-002 was waiting for approval when the owner wrote: "I write prices as 18,50, so the command must accept both 18,50 and
18.50". The format was fixed in the design, so the agent opened CR-0002 first and then updated the slice.

### 4. You want to change how the agent works, or edit CLAUDE.md

| You want | Do this |
|---|---|
| Something once | Say it in the chat |
| A way of working, always | Say "from now on…", and choose this project or all of yours ([step 12](#step-12-work-your-way)) |
| A rule about what the product does | Ask for a design change ([step 9](#step-9-change-the-design)) |
| Notes for the agent, such as "the test server is on port 4000" | Write them in `CLAUDE.md`, **outside the pp-suite block** |

pp-suite writes a block in `CLAUDE.md` between two markers, `<!-- pp-suite:begin … -->` and `<!-- pp-suite:end -->`. It is made again
when the design changes, so anything you write inside is lost. Everything outside is yours and is never touched.

**If you use `AGENTS.md`.** By default, Claude Code reads it only when there is no `CLAUDE.md`
([Claude Code docs](https://code.claude.com/docs/en/memory#agents-md)), and pp-suite creates one. To keep both, add this line to
`CLAUDE.md`, outside the block:

```
@AGENTS.md
```

### 5. You want to ask for something and do not know how

Use the same three parts every time:

1. **What you did or saw**: "I added a concert and typed 2017 instead of 2027".
2. **What happened, or why it matters**: "it was accepted, and it never shows on the site".
3. **What you want**: "it should refuse a date that has already passed".

You do not need to say whether it is a bug, a design change or a new slice. That is the agent's job.

### Short answers

- **The agent is going the wrong way.** Press `Esc` and say what you saw and what you want. Then type `/pp`.
- **You want to try an idea with no commitment.** Ask for a **spike**: a time-limited experiment whose code is thrown away. Only what you
  learned is kept.
- **A slice is too big.** Before you approve it, ask to split it. If it is already built, see [step 7](#step-7-build-the-first-one).
- **You found something while using the app.** Report it as in [step 11](#step-11-fix-a-bug). Only one slice is built at a time in a folder, so the
  fix starts when the current one closes.
- **You already have a project.** The Architect's `/architect-brownfield` studies it first. pp-suite **has not been tried on an existing
  project**, so start on a branch.

## When something gets stuck

| What you see | What it means | What to do |
|---|---|---|
| **Claude Code asks you to confirm a command you already chose** | Its own permission check. How often it asks depends on your permission mode | Check that it is the command you picked, and accept |
| **The agent says the guard refused something** | A protection worked: for example, it tried to change a locked test or the state of a slice | Nothing. It should find an allowed way, or explain what it needs from you |
| **It asks you to type a command starting with `!`** | It is not allowed to do that step itself | Ask what the command does, then type it |
| **You answered, and it asks again** | Only a clear choice counts as an approval. In the shop, `/pp` typed into a panel was not taken as a yes | Pick an option |
| **A step does not move for several minutes** | A tool is probably waiting. In the shop, a screenshot tool looked for a browser that was not installed | Press `Esc`, say what you saw and suggest another way |
| **The guard does not start in a new folder.** Nothing on the screen says so | The project was set up before 2026-12-29 and has a `.venv`, which git does not copy | In the first folder, run `ppc init --update --apply` and commit the result |
| **A tool cannot run** | It needs something you do not have. The security review skill needs a remote repository, for example | Read what the agent did instead: it says so at the close |
| **You are lost** | It happens | `ppc next` |

## Commands at a glance

### In Claude Code

`/pp` runs the others when their turn comes. Type one by name when you want only that.

| Command | What it does | Example | Step |
|---|---|---|---|
| `/pp` | The next step, whatever it is | `/pp` · `/pp SL-008` | All |
| `/pp-settings` | Shows every setting in a panel, and saves the ones you change | `/pp-settings` | 5, 13 |
| `/architect` | The design interview (from The Architect) | `/architect I want a small website to…` | 2 |
| `/pp-design` | Makes the design, applies the cuts or designs the screens | `/pp-design ui` | 3, 4 |
| `/pp-standards` | Decides the project's rules | `/pp-standards security` | 5 |
| `/pp-tools` | Decides which of your tools it uses | `/pp-tools ui-design` | 5 |
| `/pp-plan` | Splits the design into slices | `/pp-plan CAP-002` | 6 |
| `/pp-check` | Looks for what is vague, contradictory or missing | `/pp-check clarify SL-004` | 6, 7 |
| `/pp-build` | Writes the code and the tests of the slice in progress | `/pp-build` | 7 |
| `/pp-audit` | Records what was found and closes the slice | `/pp-audit` | 8 |
| `/pp-pr` | Opens the slice's pull request, gets its checks green and asks you to merge it. Only with a pull request per slice | `/pp-pr SL-004` | 8 |
| `/pp-release` | Puts what is closed in service with your click, looks at how it went and goes back if it failed. Only if you told pp-suite how your project deploys | `/pp-release` · `/pp-release back` | 14 |
| `/pp-incidents` | Looks at the errors in service and asks you what to do with each new one. Only if you told pp-suite which command lists them | `/pp-incidents` | 14 |
| `/pp-change` | Carries out a design change you accepted | `/pp-change CR-0004` | 9 |
| `/pp-practices` | Changes how a kind of work is done | `/pp-practices tests` | 12 |
| `/pp-red` | Strict cycle: writes the tests and stops | `/pp-red` | 12 |
| `/pp-green` | Strict cycle: writes the code, with the tests locked | `/pp-green` | 12 |
| `/pp-refactor` | Tidies the code without changing what it does | `/pp-refactor` | 12 |
| `/pp-maturity` | Grades how ready the code is | `/pp-maturity all` | 14 |
| `/pp-experience` | Carries out a review of the product as a user sees it | `/pp-experience RV-001` | 14 |

### In a terminal, to look

You can run these at any time: they decide nothing. Only `ppc map` writes a file, the picture itself.

| Command | What it tells you |
|---|---|
| `ppc next` | What comes next, and whose turn it is |
| `ppc status` | Which slice is in progress |
| `ppc overview` | Progress and debt, on one screen |
| `ppc inbox` | What waits for your look |
| `ppc show SL-008` | One slice, debt, change or capability in plain words |
| `ppc additions` | What the agent added, and what you decided |
| `ppc settings` | Every setting, as in the panel |
| `ppc standards` | The rules, and why each was chosen |
| `ppc tools` | The tools the project uses |
| `ppc practices` | How each kind of work is done, and which file says so |
| `ppc maturity` | How ready each part of the code is |
| `ppc map` | The project as a picture |
| `ppc asked` | How many times you were asked, and what you answered |
| `ppc validate` | Whether the files are consistent |
| `ppc check-git` | Whether the records match the git history |
| `ppc release-check` | What is left before production |

### In a terminal, to set up

| Command | What it does |
|---|---|
| `ppc init` | Reports what is missing, and changes nothing |
| `ppc init --apply` | Sets the project up |
| `ppc init --apply --update` | Moves the project to your version of pp-suite |

The other `ppc` commands start, approve and close things. The agent runs them, and your approvals go through the panel, so you do not
need to learn them. They are all in [commands](commands.md), with who may run each one.

## Costs and limits

**What it costs.** In the [first real project](first-real-project-report.md), with 34 slices, each slice cost about 3.80 USD at API prices,
and about 70% of the commits were records, not code. The ticket shop needed 49 answers in the panel for 12 slices.

**What to know before you rely on it:**

- pp-suite is **pre-alpha**. It has been used on Linux, by its author. macOS, Windows and teams have not been tried.
- **The guard is a guard rail, not a security boundary.** It stops an agent that cooperates, not one that wants to get around it.
- **There is no evidence that it writes better code** than a good prompt. What it gives you is control and a record.
- **Tests and reviews miss things.** In the shop, the tests of SL-007 were read and approved, and the review still found a case they did
  not cover.
