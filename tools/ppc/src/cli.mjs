import { existsSync, readFileSync } from 'node:fs';
import { readCatalog, renderCatalog, searchCatalog } from './catalog.mjs';
import { join, relative, resolve } from 'node:path';
import { loadProject } from './load.mjs';
import { validateModel, designFindings, RULES } from './validate.mjs';
import { checkGit, headSha, touches } from './gitcheck.mjs';
import { skillsWarning, skillCommands } from './skills.mjs';
import { mapModel, renderMermaid, writeMap } from './map.mjs';
import { describeFloorplan, DESCRIPTIONS_GUIDE, shareDescriptions, SHARED_DESCRIPTIONS } from './floorplan.mjs';
import { DESCRIPTION_PLACES, drawMap, mapCardLine, mapLine, mapStatus, openPage, readMapSettings, recommendedDescriptions, redrawAfterClose, writeMapSettings } from './mapflow.mjs';
import { designState, inboxOf, nextSteps, nextJson, noDesignNext, overview, renderNext } from './next.mjs';
import { execFileSync } from 'node:child_process';
import { checkConstitution, writeConstitution, ConstitutionError } from './constitution.mjs';
import { apply, ciWarning, makeCopy, plan as installPlan, renderPlan, InstallError } from './install.mjs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { applyChange, decideChange, openChange } from './changes.mjs';
import { sessionContext, compactInstructions, gitSubjects, gitUserName, nextFacts } from './session.mjs';
import { renderAdditions } from './additions.mjs';
import { SURFACES, renderRubric } from './rubric.mjs';
import { ROLES, renderTools, renderHave, checkTools, renderChecks } from './tools.mjs';
import { readInventory, hasTool } from './inventory.mjs';
import { checkSetup, renderCheck, renderSetup, toolsNeeded } from './mutationsetup.mjs';
import { globsOf, mutationCommand } from './mutationchoice.mjs';
import { heldBy, putBack } from './mutators/keep.mjs';
import { closedNow, measureClosed } from './cimutation.mjs';
import { BY_ID as STANDARD_IDS, recommend, renderStandards, projectFacts } from './standards.mjs';
import { otherWorktrees } from './worktrees.mjs';
import { renderDecision, linksFrom, askFor, askSecret, redCommitFiles, DecisionError, AUDIT_INPUT } from './decisions.mjs';
import { filesOf } from './fileindex.mjs';
import { incidents, recordIncident, renderIncidents } from './incidents.mjs';
import { PUSH_STOPPED, allowSecret, newRange, pushRange, renderDependencies, renderSecrets, scanDependencies, scanSecrets, secretProblem } from './scan.mjs';
import { findingsOf, proposeFindings, readSarif, renderFindings } from './findings.mjs';
import { recordLesson } from './lessons.mjs';
import { deploy, releaseState, renderReleases, rollback } from './deploy.mjs';
import { cannotCheck, releaseFacts, renderRelease } from './release.mjs';
import { changedFiles, renderAllChanges, renderChanges } from './changed.mjs';
import { generatedGlobs, testGlobs } from './testpaths.mjs';
import { AREAS, PHASES, defaultPractice, personalDir, practiceOf, practicesFor, renderAreas, renderPhase, renderPractice } from './practices.mjs';
import { proposeShortcutDebt, renderShortcuts, shortcutsOf } from './shortcuts.mjs';
import { buildPrompts, resolveTarget, writePrompts } from './prompts.mjs';
import { openReview, recordOutside } from './reviewfile.mjs';
import { renderGuide } from './guide.mjs';
import { renderInbox, askInbox } from './inbox.mjs';
import { askAll, askedFrom, dropLeft, leave, renderAll, shortHead } from './inboxall.mjs';
import { render as renderRun, run as runChats, status as runStatus, stop as stopChats } from './coordinator.mjs';
import { askList, askOffer, askStop, renderDelegate, situation } from './autonomy.mjs';
import { goOn, handOver, hold, pause, setOffer, setSmallDebt, settleSmallDebt, turnOff, whole } from './delegate.mjs';
import { askCost, askFolder, askPace, commandProblem, readPace, renderPace, testFromPackage, paceFolder } from './pace.mjs';
import { finishFolder } from './join.mjs';
import { installFromLocks, proposeFor, renderProposal, startFolders } from './parallel.mjs';
import { maturityOverview, maturityReport, maturityWorksheet, proposeMaturityDebt, recordMaturity } from './maturity.mjs';
import { renderFile, renderOverview, renderReport } from './maturity-render.mjs';
import { askedReport, renderAsked } from './asked.mjs';
import { applyChanges, parseChanges, previewChanges, readSettings, renderPreview, renderSettings, tryReading } from './settings.mjs';
import { setPace, start, stop, setAppCheck, widen, approve, reread, glance, approveSlice, approveRed, changeTests, reopenProblem, approveDebt, scheduleDebt, decideAddition, decideStandard, decideTool, decideTools, toRefactor, finish, keepCommits, mutate, status, LifecycleError } from './lifecycle.mjs';

const USAGE = `ppc — pp-suite contract tool

  Checks
    ppc validate [dir] [--strict]        check a project against the contract (strict: warnings fail too)
    ppc validate [dir] --design          judge only the design (.architect/), before any slice or debt register exists
    ppc check-git [dir]                  verify every slice audit against the real git history
    ppc rules                            list every rule the checks can emit

  Secrets and dependencies (docs/standards.md; the scanners are yours to install)
    ppc secrets [--since <commit>] [--main <branch>] [dir]
                                         look for secrets with Gitleaks in the commits no remote has, or in those after one; exit 1 when it finds
                                         one, 3 when nobody could look. --pre-push <remote> is how git's hook calls it
    ppc ask secret --secret "<id>" --reason "<why it is not one>"
                                         the panel question for a finding that is not a secret
    ppc allow-secret "<id>" --reason <why> [--by <name>] [dir]
                                         HUMAN ONLY: record in .gitleaksignore that a finding is not a secret
    ppc dependencies [dir]               the dependencies with a known vulnerability, with OSV-Scanner, which sends their names and versions to
                                         api.osv.dev; exit 1 when there are any, 3 when nobody could look
    ppc findings [<slice>] --from <report.sarif>[,...] [--since <commit>] [--main <branch>] [--json] [dir]
                                         what a scanner found, from its SARIF report: new in the slice (or after a commit), known, or from
                                         before; exit 1 when something is new, 3 when it is not known whether everything was looked at
    ppc findings [<slice>] --from <report.sarif> --propose-debt [--only <file:line or rule>,...] [--component <id>] [dir]
                                         after the person chose them in the panel: one proposed debt entry per rule and component, and one for
                                         what was there before; --component owns the files no component claims

  Setup
    ppc session [dir] [--compact]        print the state for the start of a session (a hook shows it to the agent); silent outside a project
                                         --compact: what a compaction's summary should keep (the PreCompact hook)
    ppc constitution [dir] [--check]     write the short block of project rules into CLAUDE.md; --check only verifies it is current
    ppc contract                         print where the contract's schemas, document and worked example are
    ppc init [dir] [--apply] [--copy] [--shim] [--update] [--allow-untested] [--specify <path>]
                                         check the machine and the project against the pinned versions and print the
                                         commands that would set it up; --apply runs them (needs a clean git tree);
                                         --shim also writes ~/.local/bin/ppc; --update removes and reinstalls
                                         extensions whose files differ from this repository, and moves the project to this
                                         version of ppc (.sddpp/ppc-version); --copy only makes this machine's copy of the
                                         version the project already names

  Design changes (a slice asks, a person decides, Architect.PP revises)
    ppc change-request (--slice <id> | --standard <id> | --design) --title <t> --problem <what it found> --proposal <what should change>
                       [--component a,b] [--adr ADR-0001] [--qa QA-001] [--budgets] [dir]
                                         open a change request: the design is wrong or silent about something. A slice that needs it raises
                                         it (--slice); so does an adopted standard whose gap the design must close (--standard observability,
                                         with nothing else to name yet), or the design itself when nobody was building (--design)
    ppc decide-change <CR-ID> (--accept | --reject --reason <why>) --by <name> [dir]
                                         HUMAN ONLY: accept or reject it
    ppc apply-change <CR-ID> [dir]       mark it applied, once the design revision has risen and the constitution follows it

  Slice cycle (each step changes the project or nothing at all)
    ppc approve [<id>] [--by <name>] [--accept <reason> | --drop [--reason <why>] | --pay-in <slice> | --red <commit> | --pays <debts>] [--mode light|strict] [dir]
                                         HUMAN ONLY: approve a slice to start, its red tests, a screen's mockup (SCR-…), or decide a debt entry; with no id,
                                         the one decision that is waiting; --pay-in approves debt into the slice that pays it; --pays, a slice
                                         with the debt it pays (DEBT-A,DEBT-B), in one step; --mode, the cycle a slice
                                         follows, chosen as it is approved; --red, the red tests as they
                                         were at that commit.
                                         --by defaults to the git user.name
    ppc show <id> | reread | standards [dir]
                                         the card of what is being decided, in plain words (a standard by its name: security, ...);
                                         for a closed slice, also every file it changed, as links, and the command for the diff
    ppc show <slice> --files [dir]       every file that already exists in the slice's components, one per line, with its description
    ppc approve-slice <slice> --by <name> [dir]
                                         HUMAN ONLY: planned -> ready
    ppc start <slice> [dir]              ready -> in progress, red phase
    ppc stop <slice> [dir]               in progress -> ready again, while the slice has no commits of its own (undo a start)
    ppc app-check "<command>" [dir]      name the command that opens the real app (app.check in .architect/ui.md), and nothing else
    ppc touches <slice> <file>... [dir]  before writing code: the components those files belong to that the slice does not list
    ppc shortcuts <slice> [--json] [dir] the "shortcut: <limit>, <when to upgrade>" comments the slice's commits added and are still in the code
    ppc shortcuts <slice> --propose-debt [--only <file:line>,...] [dir]
                                         after the person chose them in the panel: one proposed debt entry per component, listing them
    ppc practices [<area>] [--default] [--json] [dir]
                                         how each kind of work is done here (tests, code, security...): the project's file, else yours, else the default
    ppc practices --for <phase> [--json] [dir]
                                         what a phase follows (plan, design, build, red, green, refactor, check, audit)
    ppc practices --where                the folder of your personal practices
    ppc widen <slice> --component <id> [dir]
                                         HUMAN ONLY: add a component to a slice still to be built (no design change)
    ppc approve-red --by <name> [dir]    HUMAN ONLY: approve the committed red tests, enter green
    ppc change-tests <slice> --reason "<what to change>" [--by <name>] [dir]
                                         HUMAN ONLY: send the red tests of a strict slice back to be changed or, in green or refactor,
                                         reopen the approved ones; they are approved again, and the code written so far stays
    ppc approve-debt <DEBT-ID> --by <name> [--accept <reason> | --drop [--reason <why>]] [dir]
                                         HUMAN ONLY: decide on proposed debt (default: it becomes open; --reason records why it was dropped)
    ppc schedule-debt <DEBT-ID> --slice <slice> [dir]
                                         assign an approved (open) debt to a planned feature, fix or refactor slice that touches
                                         its component; that slice pays it
    ppc decide-addition <ADD-ID>... (--keep --reason <why> | --cut) [--alone] [--by <name>] [dir]
                                         several ids are decided the same way; additions that overlap must be decided
                                         together (--alone decides one on purpose)
    ppc decide-addition --accept-recommended [--but-cut ADD-1,ADD-2] [--but-keep ADD-3 --reason <why>] [--by <name>] [dir]
                                         keep or cut something the design contains that the person did not ask for. The person
                                         decides; an assistant may run it for what the person told it in the conversation
    ppc glance <slice> [--skip] [--by <name>] [dir]
                                         HUMAN ONLY: say you looked at what a closed slice built, as a user would meet it (--skip: you will not);
                                         never holds anything up. --by defaults to the git user.name
    ppc review (CAP-001 | --project) --mode guide|explain|delegate [--surface cli,docs] [--by <name>] [dir]
                                         HUMAN ONLY: open a review of a complete capability, or of the whole project: how it is done is your choice;
                                         the file is .sddpp/reviews/RV-NNN-*.md, and /pp-experience carries it out. --surface adds cli or docs
    ppc guide <RV-id> [dir]              the guide for someone other than the builder to try what a review covered (no number of people is assumed)
    ppc outside <RV-id> [--skip] [--note <text>] [--by <name>] [dir]
                                         HUMAN ONLY: say someone other than the builder tried it (--skip: it will not happen); never holds anything up
    ppc reread (--all | SL-001 ...) [--by <name>] [dir]
                                         HUMAN ONLY: say you read what changed in the design since the slices were planned (clears W03)
    ppc ask <slice> --mutation [dir]     offer mutation testing before a high-risk slice closes; it never holds the close up
    ppc ask security --code-scanner semgrep [dir]
                                         the question that has the CI look at the project's own code with Semgrep
    ppc ask experience --no-measure   the question that decides no command measures the quality targets
    ppc ask <id> [--budget-reason <why>] [--mutation-reason <why>] [--tests-reason <why>] [--pay-in <slice>] [--pays <debts>] [--details <text>] [dir]
                                         the question for the panel that decides it: the option that approves ends with the exact
                                         command; with a reason, the exception that lets a slice in progress close; with
                                         --pay-in, a debt entry is approved or scheduled into the slice that pays it; for a
                                         standard, --details asks to record the person's own rule (ppc ask security --details "...")
    ppc ask tools [--use "<role>=<kind>:<name>[:read-only],..."] [dir]
                                         ONE question for every role that slices call for and nobody decided: none needed, one by one, or not yet;
                                         with --use, the tools the agent proposes, each saying whether it was found on this machine
    ppc ask <role> [--tool <name> --kind <skill|plugin|mcp|cli> [--source <where>] [--pinned <version>] [--access <read-only|read-write> [--access-reason <why>]]] [dir]
                                         the panel question for a role's tool (ui-design, ui-capture, security-review, db-inspect, lean-code): with no
                                         tool, not needed or not yet; with one, a confirmation that says whether it was found on this machine
    ppc additions [dir]                  the additions in plain words: what needs you, what a recommendation settles

  Standards (security, observability, git, CI, experience, code review: decided per project, see docs/standards.md)
    ppc rubric [screen|api|cli|docs]     the criteria a review of what people meet applies, each with its source and the words it uses, or marked as pp-suite's own
    ppc standards [<standard>] [dir]     each standard, or that one: what was decided, or what is recommended from the design and the repository, and why
    ppc decide-standard <standard> (--adopt <choice> [--details <text>] | --later --trigger <what> | --not-needed --reason <why>) [--by <name>] [dir]
                                         HUMAN ONLY: decide one (security, observability, git or ci); deciding it again keeps the
                                         earlier answer in its history. --adopt custom --details "<text>" records your own rule or tool
    ppc decide-standard experience --measure-none --reason <why> [--by <name>] [dir]
                                         HUMAN ONLY: decide that no command measures the quality targets, so S04 stops saying so (a command given later replaces it)
    ppc ask production [--deploy <command>] [--verify <command>] [--rollback <command>] [--ready <command>] [--errors <command>] [--alerts <command>] [dir]
                                         the panel question for how a version reaches people (optional; docs/standards.md, "Production"): with
                                         commands, a confirmation that shows each one
    ppc decide-standard production (--adopt platform | --adopt on-approval --deploy <command>) [--verify <command>] [--rollback <command>] [--ready <command>] [--errors <command>] [--alerts <command>] [--by <name>] [dir]
                                         HUMAN ONLY: record it; nothing is deployed. Once adopted, one of the commands alone changes only that one
    ppc decide-standard --accept-recommended [--by <name>] [dir]
                                         HUMAN ONLY: take the recommendation for every standard still undecided
    ppc maturity [dir]                   one line per component: the level its design needs and how far its files are (docs/maturity.md)
    ppc maturity --component <id> [--list] [--file <path>] [--json] [dir]
                                         the report of one component: each file graded by the checklist against the level it needs, the
                                         weakest files and their findings; --file shows one file's candidates and what it takes to rise
    ppc maturity --worksheet --component <id> [--all] [--part <n>] [dir]
                                         the candidates a reviewer must classify (JSON): those without a current answer, or all of them;
                                         at most 300 per review, in parts of 60 (--part, from 1); the rest waits for the next review
    ppc maturity --record <answers.json> --component <id> [dir]
                                         keep a reviewer's answers, all or nothing; answers about code that is gone are dropped
    ppc maturity --propose-debt --component <id> [dir]
                                         one proposed debt entry per kind of finding in the component, for a person to decide
    ppc tools --catalog [--for <role>] [--search "<words>"] [--json] [dir]  plugins of the official catalog of Claude Code, from its copy on this machine; it installs nothing
    ppc tools --run-checks [dir]         run the check recorded with each adopted tool (decide-tool --check-command "<command>"): works, failed with its error, or no check
    ppc tools [--have] [dir]             with --have, everything you have (skills, plugins, MCP servers, programs) by name, for proposing a tool; otherwise each role (ui-design, security-review, cloud...): the tools chosen for it, the slices not yet closed that call for it, and whether a chosen tool is on this machine
    ppc decide-tool --roles <a,b,...> --not-needed --reason <why> | --use "<role>=<kind>:<name>[:read-only],..." [--by <name>] [dir]
                                         HUMAN ONLY: several roles at once, as ppc ask tools offers them: all not needed, or the tool proposed for each
                                         (a server that may change things is decided on its own)
    ppc decide-tool <role> --remove <tool> [--by <name>] [dir]
                                         HUMAN ONLY: take one of a role's tools out
    ppc decide-tool <role> (--adopt <tool> --kind <skill|plugin|mcp|cli> [--add] [--source <where>] [--pinned <commit|version>] [--access <read-only|read-write> [--access-reason <why>]] [--check-command "<command>"] | --later --trigger <what> | --not-needed --reason <why>) [--by <name>] [dir]
                                         HUMAN ONLY: record the skill, plugin or MCP server this project uses for a role (ui-design, ui-capture,
                                         security-review, db-inspect, lean-code); an MCP server says its access; deciding again keeps the earlier answer in history
    ppc refactor [dir]                   green -> refactor
    ppc keep <slice> [dir]               keep the commits a closed slice's audit names under refs/pp/<slice>, for a branch that is squashed or rebased
    ppc finish <slice> --audit <file.json> [--budget-reason <text>] [--mutation-reason <text>] [--tests-reason <text>] [dir]
                                         close the slice; the diff size is measured from git, and the files it changed are printed as links.
                                         The reason flags record an exception: HUMAN ONLY
    ppc ask mutation [--command <command>] [dir]
                                         the panel question that turns mutation testing on or off for the high-risk slices of the project (optional;
                                         docs/mutation-testing.md); with --command, the one that registers a command of the project
    ppc decide-standard mutation (--adopt close|close-ci [--command <command>] | --command <command>|none | --later --trigger high_risk_slice | --not-needed --reason <why>) [--by <name>] [dir]
                                         HUMAN ONLY: record that answer
    ppc mutation --setup [dir]           what to install and write so the project can be measured, for its languages; ppc installs nothing
    ppc mutation --check [--files a,b] [dir]
                                         see that it works, with a small real run
    ppc mutation --restore [dir]         put the files back as they were, after a run that was cut
    ppc mutation --closed [--list] [--since <commit>] [--main <branch>] [dir]
                                         for the CI: measure the high-risk slices that the new commits closed, if the person chose close-ci
    ppc mutation (--files a,b | --slice <id>) [dir]
                                         run mutation testing and print the score and the surviving mutants; with --slice, the close records
                                         the score if nothing changed since
    ppc prompt [<slice>] [--task red|green|refactor|audit|explore] [--stdout] [--force] [dir]
                                         write the system, negative and (when it applies) design prompt for one task
                                         under .sddpp/prompts/; without a slice or task, the one in progress
    ppc status [dir]                     what is in progress
    ppc next [dir] [--json]              whose turn it is and the exact command to run (--json: the same, for the /pp skill)
    ppc inbox [dir]                      what waits for your look and holds nothing up (glances, reviews, outside tests, tool roles), oldest first
    ppc asked [dir] [--json]             how the person's side went, in numbers: panel answers (carried out, not yet, own words), glances, budget; reads only
    ppc ask inbox [dir]                  up to four of those in one question panel, oldest first, each with the options of its own question
    ppc inbox --all, ppc ask inbox --all the same for the decisions that wait in every folder of the project, first what holds a chat up
    ppc pace [--json]                    how much of the work with several slices at once pp-suite does: manual (the default), assisted or automatic
    ppc pace <manual|assisted|automatic> [--by <name>]
                                         HUMAN ONLY: change it, in the project's main folder (ppc ask pace puts it in the panel)
    ppc pace (--install "<command>" | --no-install | --prepare "<command>" | --no-prepare | --test "<command>") [--by <name>]
                                         HUMAN ONLY: what ppc parallel start runs in a new folder, for its dependencies and for a port and a database of
                                         its own (ppc ask install, ppc ask prepare --command "<command>"); and --test, what ppc parallel finish runs before it joins
                                         (ppc ask test)
    ppc pace (--cost <usd> | --chats <1-3> | --sessions <n>) [--by <name>]
                                         HUMAN ONLY: the most one run of the automatic pace may spend (ppc ask cost), its chats at once (2) and in all (10)
    ppc parallel [--json]                which slices are under way in other folders, and which can go beside them
    ppc settings [--json] [dir]          every setting in one place: its value, who chose it and how it changes
    ppc settings --profile <light|basic|strict> [--json]
                                         what a profile would change and what of yours it keeps; it saves nothing
    ppc settings --apply '<json>' --seen <mark> [--by <name>]
                                         HUMAN ONLY: save several settings at once, or none (--preview '<json>' shows them first)
    ppc settings --try "<command>" [--json] [dir]
                                         HUMAN ONLY: run a command that lists errors or alerts once, and say what it reads; it writes nothing
    ppc delegate [--json]                the slices you let start without being asked before each one, and where they stand
    ppc delegate <slice> <slice>... (--stop-after <n> | --no-stop) [--days <1-30>] [--seen <mark>] [--by <name>]
                                         HUMAN ONLY: let these start one after another, and stop when <n> wait for you to look (ppc ask delegate puts it
                                         in the panel). It ends when all are closed, or after 7 days
    ppc delegate --go-on [<slice>...]    HUMAN ONLY: you looked at these, and it goes on
    ppc delegate --hold | --off          stop because something is wrong, or go back to being asked about every slice
    ppc delegate --pause                 a limit of use was reached: finish the slice under way and start no other
    ppc delegate --offer on|off          HUMAN ONLY to turn on: offer it as one more option when a slice waits for your approval
    ppc delegate --small-debt on|off     HUMAN ONLY to turn on (it is on at first): write the small debt of those slices down, and ask about all of it at the end
    ppc delegate --keep-debt <debt>... | --pay-debt <slice> <debt>...
                                         HUMAN ONLY: that small debt stays on the list, or that slice pays it (ppc ask small-debt puts it in the panel)
    ppc parallel start <slice>...        in the assisted and automatic paces: a folder beside the project for each, on its branch, with its ignored files
                                         (.worktreeinclude) and its dependencies. Repeat it for a slice whose folder was not finished
    ppc parallel run [--retry <slice>]   in the automatic pace: launch a chat for each approved slice, join what is closed, and end when the person is
                                         needed. --retry: once the person says a slice that stopped may go on
    ppc parallel status [--json]         what it launched, what waits for the person and what was spent
    ppc parallel stop                    launch nothing more and end the chats it launched; the folders stay
    ppc parallel finish <slice> [--keep-folder]
                                         join a closed slice to the local main branch, only with no conflict, all the tests passing and 0 errors of
                                         check-git; then keep its captures and remove its folder, unless something would be lost. It pushes nothing
    ppc overview [dir]                   where the project stands: slices, capabilities, debt, contract
    ppc deploy <commit> [--by <name>] [dir]
                                         HUMAN ONLY: put that commit in service with the project's own command, check it and record it in a tag
                                         (ppc ask deploy gives the exact command; docs/standards.md, "Production")
    ppc rollback [--by <name>] [dir]     HUMAN ONLY: go back with the project's own command (ppc ask rollback)
    ppc releases [dir] [--json]          what is in service by the records, the closed slices that wait, and every try
    ppc incidents [--json] [--from <file.json>] [dir]
                                         the errors and alerts in service, from the project's commands or a file: new, known, or back after their fix
                                         (docs/incidents.md)
    ppc incidents --record <INC-…> --component <id> --title <text> --cost <low|medium|high> --why <text> [--with <INC-…,INC-…>] [--from <file.json>] [dir]
                                         write one as proposed debt, so that a person decides it (ppc ask DEBT-…); --with: the other signals of the
                                         same incident
    ppc incidents --lesson <DEBT-…> --gap <missing|late|ignored> --component <id> --title <text> --cost <low|medium|high> --why <text> [dir]
                                         write the one improvement an incident leaves as proposed debt, so that a person decides it
    ppc release-check [dir] [--json]     what holds the project up before production, what is worth a look and what pp-suite cannot check;
                                         reads only, runs no test. Exit code: 0 nothing holds it up, 1 something does, 2 it cannot be checked
    ppc map [dir] [--stdout | --html | --open]
                                         the project as a picture: components, capabilities and screens, read from the design and the slices.
                                         Writes .sddpp/map/map.md (mermaid diagrams, shown by GitHub); --stdout prints it and writes nothing;
                                         --html also draws the interactive map with Floorplan (adopted, see THIRD_PARTY.md), reading the code,
                                         into floorplan/index.html (a folder git ignores); --open draws it too and shows it in the browser
    ppc map --describe [dir]             draw the map, then list the files with no description and the worksheets to write them from
    ppc map --on --descriptions <shared|clone> [--open] | --off [dir]
                                         put the map in the flow (off by default): each slice that closes redraws it, the session start
                                         redraws it in the background when it is behind, and ppc next gives its link; with --open the browser
                                         opens it when a slice closes. The descriptions of the files are shared (in .sddpp/, in git) or kept
                                         per clone (out of git): a person decides, and --on without it explains both and recommends one
    ppc map --descriptions <shared|clone> [dir]
                                         change where the descriptions live; switching to shared keeps what was written
    ppc help [<command>]                 this text, or only the lines of one command; \`ppc <command> --help\` does the same and nothing else
`;

const VALUE_OPTIONS = new Set(['--try', '--remove', '--search', '--profile', '--preview', '--apply', '--small-debt', '--stop-after', '--days', '--seen', '--offer', '--code-scanner', '--since', '--main', '--pre-push', '--secret', '--tests-reason', '--lesson', '--gap', '--with', '--errors', '--alerts', '--from', '--why', '--chats', '--cost', '--sessions', '--retry', '--red', '--install', '--prepare', '--test', '--command', '--for', '--only', '--record', '--file', '--part', '--check-command', '--standard', '--roles', '--use', '--measure', '--tools', '--add-tool', '--tool', '--note', '--mode', '--surface', '--descriptions', '--by', '--audit', '--files', '--slice', '--accept', '--budget-reason', '--mutation-reason', '--reason', '--task', '--specify', '--title', '--problem', '--proposal', '--component', '--adr', '--qa', '--but-cut', '--but-keep', '--pay-in', '--pays', '--add-component', '--change-tests', '--mockup', '--adopt', '--details', '--trigger', '--kind', '--source', '--pinned', '--access', '--access-reason', '--deploy', '--verify', '--rollback', '--ready']);
// What each command accepts. Anything else is refused: an option that is silently ignored can turn a request for help, or a typo,
// into an approval (`ppc approve --help` once approved the one slice that could be approved).
const OPTIONS = {
  secrets: ['--since', '--main', '--pre-push'], dependencies: [], findings: ['--from', '--since', '--main', '--propose-debt', '--only', '--component', '--json'], 'allow-secret': ['--reason', '--by'],
  rules: [], validate: ['--strict', '--design'], 'check-git': [], start: [], stop: [], 'app-check': [], 'approve-slice': ['--by'], approve: ['--by', '--accept', '--drop', '--reason', '--pay-in', '--pays', '--mockup', '--red', '--mode'],
  settings: ['--json', '--by', '--seen', '--profile', '--preview', '--apply', '--try'],
  delegate: ['--json', '--by', '--stop-after', '--no-stop', '--days', '--seen', '--off', '--hold', '--pause', '--go-on', '--offer', '--small-debt', '--keep-debt', '--pay-debt'],
  pace: ['--json', '--by', '--install', '--no-install', '--prepare', '--no-prepare', '--test', '--chats', '--cost', '--sessions'], parallel: ['--json', '--keep-folder', '--retry'], show: ['--files'], shortcuts: ['--json', '--propose-debt', '--only'], inbox: ['--all'], asked: ['--json'], ask: ['--stop-after', '--days', '--offer', '--code-scanner', '--secret', '--reason', '--all', '--leave', '--cost', '--command', '--no-measure', '--mutation', '--budget-reason', '--mutation-reason', '--tests-reason', '--pay-in', '--pays', '--add-component', '--change-tests', '--details', '--measure', '--tools', '--add-tool', '--tool', '--kind', '--source', '--pinned', '--access', '--access-reason', '--use', '--check-command', '--deploy', '--verify', '--rollback', '--ready', '--errors', '--alerts'], touches: [], widen: ['--component'], reread: ['--all', '--by'], guide: [], outside: ['--by', '--skip', '--note'], glance: ['--by', '--skip'], review: ['--project', '--mode', '--surface', '--by'], 'approve-debt': ['--by', '--accept', '--drop', '--reason'], 'schedule-debt': ['--slice'],
  'decide-addition': ['--keep', '--cut', '--alone', '--by', '--reason', '--accept-recommended', '--but-cut', '--but-keep'], additions: [],
  'decide-tool': ['--add', '--remove', '--roles', '--use', '--adopt', '--kind', '--source', '--pinned', '--access', '--access-reason', '--later', '--trigger', '--not-needed', '--reason', '--by', '--check-command'],
  rubric: [], standards: [], tools: ['--have', '--run-checks', '--catalog', '--for', '--search', '--json'], 'decide-standard': ['--code-scanner', '--command', '--deploy', '--verify', '--rollback', '--ready', '--errors', '--alerts', '--measure', '--measure-none', '--tools', '--add-tool', '--adopt', '--details', '--later', '--trigger', '--not-needed', '--reason', '--accept-recommended', '--by'],
  'change-request': ['--slice', '--standard', '--design', '--title', '--problem', '--proposal', '--component', '--adr', '--qa', '--budgets'],
  'decide-change': ['--accept', '--reject', '--by', '--reason'], 'apply-change': [], 'approve-red': ['--by'], 'change-tests': ['--reason', '--by'], refactor: [],
  keep: [], finish: ['--audit', '--budget-reason', '--mutation-reason', '--tests-reason'], mutation: ['--files', '--slice', '--setup', '--check', '--restore', '--closed', '--list', '--since', '--main'], next: ['--json'], overview: [], 'release-check': ['--json'], deploy: ['--by'], rollback: ['--by'], releases: ['--json'], incidents: ['--json', '--from', '--record', '--lesson', '--gap', '--with', '--component', '--title', '--cost', '--why'], map: ['--stdout', '--html', '--page-only', '--open', '--on', '--off', '--describe', '--descriptions'],
  constitution: ['--check'], session: ['--compact'], contract: [], init: ['--apply', '--copy', '--shim', '--update', '--allow-untested', '--specify'],
  practices: ['--for', '--json', '--default', '--where'],
  prompt: ['--task', '--stdout', '--force'], status: [],
  maturity: ['--component', '--list', '--file', '--json', '--worksheet', '--all', '--part', '--record', '--propose-debt'],
};

/** The usage lines of one command (its entry and the lines that continue it), or all of them when there is no such entry. */
function usageFor(name) {
  const blocks = [];
  for (const line of USAGE.split('\n')) {
    if (/^ {4}ppc /.test(line)) blocks.push({ name: line.trim().split(/\s+/)[1], lines: [line] });
    else if (/^ {5,}\S/.test(line) && blocks.length) blocks.at(-1).lines.push(line);
  }
  const own = blocks.filter((b) => b.name === name);
  return own.length ? `${own.flatMap((b) => b.lines).join('\n')}\n` : USAGE;
}

const [command, ...rest] = process.argv.slice(2);
// Help never does anything else: it comes before any command is looked at.
if (command === 'help' || command === '--help' || command === '-h' || rest.includes('--help') || rest.includes('-h')) {
  const asked = command === 'help' ? rest[0] : command;
  process.stdout.write(asked && OPTIONS[asked] ? usageFor(asked) : USAGE);
  process.exit(0);
}
const positionals = [];
const flags = new Set();
const options = new Map();
const unknown = [];
for (let i = 0; i < rest.length; i++) {
  // `--accept` takes a reason in approve-debt, and is a plain flag in decide-change; `--apply` takes changes in settings, and is a plain flag in init; `--files` takes a list in mutation, and is a plain flag in show
  const known = OPTIONS[command]?.includes(rest[i]);
  const plain = (rest[i] === '--apply' && command === 'init') || (rest[i] === '--accept' && command === 'decide-change') || (rest[i] === '--files' && command === 'show') || (rest[i] === '--offer' && command === 'ask');
  if (VALUE_OPTIONS.has(rest[i]) && !plain) options.set(rest[i].slice(2), rest[++i]);
  else if (rest[i].startsWith('-') && rest[i].length > 1) flags.add(rest[i]);
  else positionals.push(rest[i]);
  if (rest[i]?.startsWith('-') && rest[i].length > 1 && !known) unknown.push(rest[i]);
}
if (OPTIONS[command] && unknown.length) {
  console.error(`ppc ${command}: unknown option ${unknown[0]} (ppc ${command} --help shows what it takes). Nothing was done.`);
  process.exit(2);
}
const dirAt = (index) => resolve(positionals[index] ?? '.');

/** Shared description files a merge left broken: left out of the map and never deleted, so a person settles them. */
function warnConflicts(conflicts) {
  for (const file of conflicts ?? []) {
    console.error(`Warning: ${file} is not valid JSON (a merge conflict?), so that description is left out of the map. Keep one side, or delete the file and write it again: ppc map --describe`);
  }
}

function report(findings) {
  for (const f of findings) console.log(`${f.severity === 'error' ? 'error  ' : 'warning'} ${f.rule.padEnd(6)} ${f.file}: ${f.message}`);
  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.length - errors;
  console.log(`${errors} error(s), ${warnings} warning(s)`);
  return { errors, warnings };
}

/** The files a closed slice changed, or null when it has no commits (a spike, a slice that is not closed) or this is not a git repository. */
function changesOf(root, model, id) {
  const commits = model.slices.find((s) => s.data.id === id)?.data.audit?.commits;
  if (!commits?.length || !headSha(root)) return null;
  const blueprint = model.blueprint?.data;
  return changedFiles(root, commits, { generated: generatedGlobs(blueprint), tests: testGlobs(blueprint) });
}

function transition(run) {
  try {
    const result = run();
    console.log(result.text ?? JSON.stringify(result));
  } catch (error) {
    if (!(error instanceof LifecycleError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

switch (command) {
  case 'rules':
    for (const [id, text] of Object.entries(RULES)) console.log(`${id.padEnd(7)}${text}`);
    break;
  case 'validate': {
    const root = dirAt(0);
    const model = loadProject(root);
    let findings = validateModel(model);
    if (flags.has('--design')) findings = designFindings(findings);
    const { errors, warnings } = report(findings);
    process.exit(errors || (flags.has('--strict') && warnings) ? 1 : 0);
    break;
  }
  case 'check-git': {
    const root = dirAt(0);
    const model = loadProject(root);
    const findings = validateModel(model);
    if (!findings.some((f) => f.severity === 'error')) findings.push(...checkGit(model, root));
    process.exit(report(findings).errors ? 1 : 0);
    break;
  }
  case 'pace': {
    const root = resolve('.');
    const command = (name) => (flags.has(`--no-${name}`) ? false : options.has(name) ? options.get(name) ?? '' : undefined);
    if (positionals.length || command('install') !== undefined || command('prepare') !== undefined || ['test', 'chats', 'cost', 'sessions'].some((n) => options.has(n))) {
      transition(() => setPace(root, positionals, { by: options.get('by') ?? gitUserName(root), install: command('install'), prepare: command('prepare'), test: command('test'), chats: options.get('chats'), cost: options.get('cost'), sessions: options.get('sessions') }));
      break;
    }
    const { problem, ...now } = readPace(root);
    process.stdout.write(flags.has('--json') ? `${JSON.stringify(now)}\n` : renderPace(now));
    if (problem) {
      console.error(`The pace cannot be read, so it counts as manual. ${problem}`);
      process.exit(1);
    }
    break;
  }
  case 'settings': {
    const root = dirAt(0);
    const write = (result, words) => process.stdout.write(flags.has('--json') ? `${JSON.stringify(result)}\n` : words(result));
    if (['profile', 'preview', 'apply', 'try'].filter((o) => options.has(o)).length > 1) {
      console.error('one thing at a time: --profile, --preview, --apply or --try. Nothing was done.');
      process.exit(2);
    }
    try {
      if (options.has('apply')) write(applyChanges(root, parseChanges(options.get('apply')), { by: options.get('by') ?? gitUserName(root), seen: options.get('seen') }), (r) => renderPreview(r, { saved: true }));
      else if (options.has('try')) write(tryReading(root, options.get('try')), (r) => `${r.works ? `It works: ${r.total} now.` : `It does not work. ${r.why}`}\n`);
      else if (options.has('preview') || options.has('profile')) write(previewChanges(root, parseChanges(options.get('preview') ?? JSON.stringify({ profile: options.get('profile') ?? '' }))), renderPreview);
      else write(readSettings(root), renderSettings);
    } catch (error) {
      if (!(error instanceof LifecycleError)) throw error;
      console.error(error.message);
      process.exit(error.code === 'STALE' ? 3 : 1);
    }
    break;
  }
  case 'delegate': {
    const isId = (p) => /^(SL|DEBT)-/.test(p);
    const root = resolve(positionals.find((p) => !isId(p)) ?? '.');
    const ids = positionals.filter(isId);
    const by = options.get('by') ?? gitUserName(root);
    const doing = ['--off', '--hold', '--pause', '--go-on', '--keep-debt', '--pay-debt'].filter((f) => flags.has(f));
    if (doing.length + ['offer', 'small-debt'].filter((o) => options.has(o)).length > 1) {
      console.error('one thing at a time: --off, --hold, --pause, --go-on, --offer, --small-debt, --keep-debt or --pay-debt. Nothing was done.');
      process.exit(2);
    }
    if (doing[0] === '--off') transition(() => turnOff(root));
    else if (doing[0] === '--hold') transition(() => hold(root));
    else if (doing[0] === '--pause') transition(() => pause(root));
    else if (doing[0] === '--go-on') transition(() => goOn(root, ids, { by }));
    else if (doing[0] === '--keep-debt') transition(() => settleSmallDebt(root, ids, { by }));
    else if (doing[0] === '--pay-debt') transition(() => settleSmallDebt(root, ids.slice(1), { by, payIn: ids[0] }));
    else if (options.has('small-debt')) transition(() => setSmallDebt(root, options.get('small-debt'), { by }));
    else if (options.has('offer')) transition(() => setOffer(root, options.get('offer'), { by }));
    else if (ids.length) transition(() => handOver(root, ids, { by, stopAfter: options.get('stop-after'), noStop: flags.has('--no-stop'), days: options.get('days'), seen: options.get('seen') }));
    else {
      const model = loadProject(paceFolder(root));
      const offer = model.autonomy?.data?.offer === true;
      const now = situation(model);
      process.stdout.write(flags.has('--json') ? `${JSON.stringify({ state: 'off', ...now, offer, folder: paceFolder(root) })}\n` : renderDelegate(now, offer));
    }
    break;
  }
  case 'parallel': {
    const root = resolve('.');
    if (process.env.PP_CHAT && positionals.length) {
      console.error('this chat was launched by ppc parallel run, which is the one that makes the folders, launches and joins');
      process.exit(1);
    }
    if (positionals[0] === 'start') {
      let problems = [];
      transition(() => {
        const made = startFolders(root, positionals.slice(1));
        problems = made.problems;
        return made;
      });
      for (const p of problems) console.error(p);
      if (problems.length) {
        console.error('Fix the cause, then run ppc parallel start again for that slice.');
        process.exit(1);
      }
      break;
    }
    if (['run', 'stop', 'status'].includes(positionals[0])) {
      try {
        const said = positionals[0] === 'run' ? await runChats(root, { retry: (options.get('retry') ?? '').split(',').filter(Boolean) }) : positionals[0] === 'stop' ? await stopChats(root) : runStatus(root);
        if (!said) console.log('Nothing was launched here.');
        else console.log(flags.has('--json') ? JSON.stringify(said, null, 2) : said.text ?? renderRun(said));
      } catch (error) {
        if (!(error instanceof LifecycleError)) throw error;
        console.error(error.message);
        process.exit(1);
      }
      break;
    }
    if (positionals[0] === 'finish') {
      transition(() => finishFolder(root, positionals.slice(1), { keepFolder: flags.has('--keep-folder') }));
      break;
    }
    if (positionals.length) {
      console.error('usage: ppc parallel [--json] | ppc parallel start <slice>... | ppc parallel finish <slice> [--keep-folder] | ppc parallel run [--retry <slice>] | ppc parallel status | ppc parallel stop');
      process.exit(2);
    }
    const { model, proposal, pace } = proposeFor(root);
    if (!model.blueprint) {
      console.error('there is no design yet (.architect/blueprint.yaml), so there are no slices');
      process.exit(1);
    }
    process.stdout.write(flags.has('--json') ? `${JSON.stringify({ pace, ...proposal }, null, 2)}\n` : renderProposal(model, proposal, pace));
    break;
  }
  case 'start':
    transition(() => start(dirAt(1), positionals[0]));
    break;
  case 'findings': {
    const from = options.get('from')?.split(',').map((f) => f.trim()).filter(Boolean) ?? [];
    if (!from.length) {
      console.error('usage: ppc findings [<slice>] --from <report.sarif>[,...] [--since <commit>] [--main <branch>] [--propose-debt [--only <file:line>,...] [--component <id>]] [dir]');
      process.exit(2);
    }
    const slice = positionals.find((p) => /^SL-\d+$/.test(p));
    const root = resolve(positionals.find((p) => p !== slice) ?? '.');
    const reports = from.map((f) => {
      try {
        return readSarif(readFileSync(f, 'utf8'));
      } catch (error) {
        return { tools: [], findings: [], unknown: [`the report ${f} cannot be read (${error.code ?? error.message}): nobody knows what the scanner found`] };
      }
    });
    const which = { slice, since: options.get('since'), main: options.get('main') };
    if (flags.has('--propose-debt')) {
      transition(() => proposeFindings(root, reports, { ...which, only: options.get('only')?.split(',').map((f) => f.trim()).filter(Boolean), component: options.get('component') }));
      break;
    }
    try {
      const found = findingsOf(root, reports, which);
      process.stdout.write(flags.has('--json') ? `${JSON.stringify(found, null, 2)}\n` : renderFindings(found));
      process.exitCode = found.unknown.length ? 3 : found.findings.some((f) => f.state === 'new') ? 1 : 0;
    } catch (error) {
      console.error(error instanceof LifecycleError ? error.message : `git could not say what is new here: ${error.message}`);
      process.exitCode = error instanceof LifecycleError ? 1 : 3;
    }
    break;
  }
  case 'shortcuts': {
    const id = positionals.find((p) => /^SL-/.test(p));
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    if (!id) {
      console.error('usage: ppc shortcuts <slice> [--json] [--propose-debt [--only <file:line>,...]] [dir]');
      process.exit(2);
    }
    if (flags.has('--propose-debt')) {
      const only = options.get('only')?.split(',').map((k) => k.trim()).filter(Boolean);
      const r = proposeShortcutDebt(root, id, { only });
      const made = r.created.map((c) => `${c.id} (${c.component}, ${c.count} shortcut${c.count === 1 ? '' : 's'})`);
      console.log(made.length ? `Proposed: ${made.join(', ')}. A person accepts or drops them (ppc show <id>).` : 'No debt was written.');
      if (r.kept.length) console.log(`Already proposed for ${id}: ${r.kept.join(', ')}.`);
      if (r.unowned.length) console.log(`No component claims ${r.unowned.map((s) => `${s.file}:${s.line}`).join(', ')}; not written as debt.`);
      break;
    }
    const items = shortcutsOf(root, loadProject(root), id);
    process.stdout.write(flags.has('--json') ? `${JSON.stringify(items, null, 2)}
` : renderShortcuts(id, items));
    break;
  }
  case 'practices': {
    if (flags.has('--where')) {
      const mine = personalDir();
      if (!mine) {
        console.error('this machine names no home folder (HOME), so there is no place for a personal practice');
        process.exit(1);
      }
      console.log(mine);
      break;
    }
    const known = AREAS.some((a) => a.id === positionals[0]);
    const dir = positionals[known ? 1 : 0];
    const phase = options.get('for');
    if ((phase !== undefined && !PHASES.includes(phase)) || (dir && !existsSync(dir))) {
      console.error(phase !== undefined && !PHASES.includes(phase) ? `unknown phase ${phase}: use ${PHASES.join(', ')}` : `unknown area ${dir}: use ${AREAS.map((a) => a.id).join(', ')}`);
      process.exit(2);
    }
    const root = resolve(dir ?? '.');
    const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
    if (known) {
      const p = flags.has('--default') ? defaultPractice(positionals[0]) : practiceOf(root, positionals[0]);
      process.stdout.write(flags.has('--json') ? json(p) : renderPractice(p));
    } else if (phase) {
      const list = practicesFor(loadProject(root), phase);
      process.stdout.write(flags.has('--json') ? json(list) : renderPhase(phase, list));
    } else process.stdout.write(flags.has('--json') ? json(AREAS.map((a) => practiceOf(root, a.id))) : renderAreas(root));
    break;
  }
  case 'touches': {
    const root = resolve('.');
    const [id, ...files] = positionals;
    const dir = files.length && existsSync(join(files.at(-1), '.architect')) ? files.pop() : null;
    const model = loadProject(dir ? resolve(dir) : root);
    const s = model.slices.find((x) => x.data.id === id)?.data;
    if (!s || !files.length) {
      console.error(s ? 'usage: ppc touches <slice> <file>... [dir]' : `unknown slice ${id}`);
      process.exit(2);
    }
    const r = touches(model, s, files);
    if (r.noPaths) {
      console.log('No component of the design declares `paths`, so ppc cannot tell which files belong to which: check by reading the code.');
      break;
    }
    if (!r.missing.length) {
      console.log(`${id} lists every component these files belong to.`);
      break;
    }
    for (const [file, owners] of Object.entries(r.foreign)) console.log(`${file} belongs to ${owners.join(', ')}`);
    console.log(`\n${id} lists ${s.components.join(', ')}. Before writing code, put it to the person: ${r.missing.map((c) => `ppc ask ${id} --add-component ${c}`).join('  ·  ')}`);
    process.exit(1);
  }
  case 'widen':
    transition(() => widen(dirAt(1), positionals[0], options.get('component')));
    break;
  case 'app-check':
    transition(() => setAppCheck(dirAt(1), positionals[0]));
    break;
  case 'stop':
    transition(() => stop(dirAt(1), positionals[0]));
    break;
  case 'approve-slice':
    transition(() => approveSlice(dirAt(1), positionals[0], options.get('by') ?? gitUserName(dirAt(1))));
    break;
  case 'approve': {
    // `ppc approve [id] [dir]`: the id starts with SL- or DEBT-; anything else is the directory
    const isId = (p) => /^(SL|DEBT|CR|[A-Z]+)-/.test(p) && !p.includes('/');
    const id = positionals.find(isId);
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    transition(() => approve(root, id, { by: options.get('by') ?? gitUserName(root), accept: options.get('accept'), drop: flags.has('--drop'), reason: options.get('reason'), payIn: options.get('pay-in'), pays: options.get('pays'), mockup: options.get('mockup'), red: options.get('red'), mode: options.get('mode') }));
    break;
  }
  case 'show': {
    const id = positionals.find((p) => (/^([A-Z]+-|reread$|standards$|review$)/.test(p) || STANDARD_IDS.has(p)) && !p.includes('/'));
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    const model = loadProject(root);
    if (flags.has('--files')) {
      const slice = model.slices.find((s) => s.data.id === id);
      if (!slice) {
        console.error(`ppc show --files: ${id ?? 'a slice id'} is not a slice (usage: ppc show <slice> --files [dir])`);
        process.exit(1);
      }
      const files = filesOf(root, model, slice.data.components ?? []);
      if (!files) {
        console.error('ppc show --files: the files are read from git, and this is not a git repository');
        process.exit(1);
      }
      for (const f of files) console.log(`${f.file}${f.description ? ` — ${f.description}` : ''}`);
      break;
    }
    const changes = changesOf(root, model, id);
    const decided = id ? renderDecision(model, id, { changes: changes ? renderAllChanges(changes) : '', redFiles: redCommitFiles(root, id), auditInput: existsSync(join(root, AUDIT_INPUT)) }) : null;
    const onMap = decided && model.blueprint ? mapCardLine(root, model) : '';
    // the card of a slice in another folder of this clone, asked for from the main one: its links start here
    const way = otherWorktrees(process.cwd()).some((w) => w.folder === root) ? relative(process.cwd(), root) : '';
    const card = decided && linksFrom(onMap ? `${decided}\n${onMap}\n` : decided, way);
    if (!card) {
      console.error(id ? `${id}: there is nothing with that id (a slice SL-…, a debt entry DEBT-… or a change request CR-…)` : 'usage: ppc show <id> [dir]');
      process.exit(1);
    }
    process.stdout.write(card);
    break;
  }
  case 'ask': {
    if (positionals[0] === 'delegate') {
      const root = resolve(positionals.slice(1).find((p) => !/^SL-\d+$/.test(p)) ?? '.');
      const ids = positionals.filter((p) => /^SL-\d+$/.test(p));
      const model = loadProject(root);
      try {
        const number = (name, most) => (options.has(name) ? whole(options.get(name), name, most) : undefined);
        const asked = flags.has('--offer') ? askOffer() : (!ids.length && paceFolder(root) === root && askStop(model)) || askList(root, model, ids, { stopAfter: number('stop-after', 1000), days: number('days', 30) });
        if (asked.problem) throw new LifecycleError(asked.problem);
        process.stdout.write(`${JSON.stringify(asked, null, 2)}\n`);
      } catch (error) {
        if (!(error instanceof LifecycleError)) throw error;
        console.error(error.message);
        process.exit(1);
      }
      break;
    }
    const FOLDER = ['install', 'prepare', 'test'];
    const roleIds = new Set(ROLES.map((r) => r.id));
    const id = positionals.find((p) => (/^([A-Z]+-|reread$|standards$|review$|tools$|inbox$|small-debt$|pace$|install$|prepare$|test$|cost$|deploy$|rollback$|secret$)/.test(p) || STANDARD_IDS.has(p) || roleIds.has(p)) && !p.includes('/'));
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    // a tool the agent names is looked for in the person's home, so the question can say whether pp-suite found it (it never claims it did without looking)
    const named = options.get('tool');
    const installed = named !== undefined && options.get('kind') ? hasTool(readInventory({ home: homedir(), root }), options.get('kind'), named) : undefined;
    const inventory = options.get('use') !== undefined ? readInventory({ home: homedir(), root }) : undefined;
    // a role with a known tool says whether it is on this machine, looked up here (docs/tools.md)
    const known = named === undefined ? ROLES.find((r) => r.id === id)?.known : undefined;
    const knownInstalled = known ? hasTool(readInventory({ home: homedir(), root }), known.kind, known.name) : undefined;
    let question;
    try {
      if (FOLDER.includes(id) && options.has('command') && commandProblem(options.get('command'))) throw new DecisionError(`--command: ${commandProblem(options.get('command'))}`);
      question = id === 'secret' ? askSecret(options.get('secret'), options.get('reason')) : FOLDER.includes(id) ? askFolder(id, options.get('command') ?? { install: installFromLocks, test: testFromPackage }[id]?.(root) ?? null) : id === 'cost' ? askCost(options.get('cost')) : id === 'pace' ? askPace(root) : id === 'inbox' ? (flags.has('--all') ? askAll(root) : askInbox(loadProject(root))) : id ? askFor(loadProject(root), id, { command: options.get('command'), codeScanner: options.get('code-scanner'), mutation: flags.has('--mutation'), noMeasure: flags.has('--no-measure'), redFiles: redCommitFiles(root, id), redHead: shortHead(root), budgetReason: options.get('budget-reason'), mutationReason: options.get('mutation-reason'), testsReason: options.get('tests-reason'), payIn: options.get('pay-in'), pays: options.get('pays'), addComponent: options.get('add-component'), changeTests: options.get('change-tests'), details: options.get('details'), measure: options.get('measure'), tools: options.get('tools'), addTool: options.get('add-tool'), tool: named, kind: options.get('kind'), source: options.get('source'), pinned: options.get('pinned'), access: options.get('access'), accessReason: options.get('access-reason'), installed, use: options.get('use'), inventory, check: options.get('check-command'), knownInstalled, deploy: options.get('deploy'), verify: options.get('verify'), rollback: options.get('rollback'), ready: options.get('ready'), errors: options.get('errors'), alerts: options.get('alerts') }) : null;
    } catch (error) {
      if (!(error instanceof DecisionError)) throw error;
      console.error(error.message);
      process.exit(1);
    }
    if (!question) {
      console.error(id ? `${id}: there is nothing to decide on that id right now` : 'usage: ppc ask <id> [dir]');
      process.exit(1);
    }
    if (options.has('change-tests')) {
      const closed = loadProject(root).slices.find((s) => s.data.id === id && s.data.status === 'done');
      const problem = closed && reopenProblem(root, closed);
      if (problem) {
        console.error(problem);
        process.exit(1);
      }
    }
    if (question && options.has('change-tests')) question = askedFrom(question, process.cwd(), root);
    if (flags.has('--leave')) {
      if (!/^SL-/.test(id) || !options.size) {
        console.error('--leave is for a question about a slice that nothing on disk says: --budget-reason, --mutation-reason, --tests-reason, --add-component or --change-tests');
        process.exit(1);
      }
      leave(root, id, { budgetReason: options.get('budget-reason'), mutationReason: options.get('mutation-reason'), testsReason: options.get('tests-reason'), addComponent: options.get('add-component'), changeTests: options.get('change-tests') });
      console.log(`Left for the person, who sees it with ppc inbox --all: ${question.questions[0].question}`);
      break;
    }
    process.stdout.write(`${JSON.stringify(question, null, 2)}\n`);
    break;
  }
  case 'asked': {
    const root = dirAt(0);
    const model = loadProject(root);
    if (!model.blueprint) {
      console.error('there is no design yet (.architect/blueprint.yaml); there is nothing to report');
      process.exit(1);
    }
    let lines = [];
    try {
      lines = readFileSync(join(root, '.sddpp/answers.jsonl'), 'utf8').split('\n').map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      });
    } catch {
      // no answers yet: the slices are still reported
    }
    const report = askedReport(model, lines);
    process.stdout.write(flags.has('--json') ? `${JSON.stringify(report, null, 2)}\n` : renderAsked(report));
    break;
  }
  case 'inbox': {
    const root = dirAt(0);
    if (flags.has('--all')) {
      process.stdout.write(renderAll(root));
      break;
    }
    const model = loadProject(root);
    if (!model.blueprint) {
      process.stdout.write('Nothing waits for your look: there is no design yet.\n');
      break;
    }
    process.stdout.write(renderInbox(inboxOf(nextSteps(model, [], []))));
    break;
  }
  case 'guide': {
    const id = positionals.find((p) => /^RV-\d+$/.test(p));
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    const entry = id ? loadProject(root).reviews.find((r) => r.data.id === id) : null;
    if (!entry) {
      console.error(id ? `unknown review ${id}` : 'say which review: ppc guide RV-001');
      process.exit(1);
    }
    process.stdout.write(renderGuide(loadProject(root), entry.data));
    break;
  }
  case 'outside': {
    const id = positionals.find((p) => /^RV-\d+$/.test(p));
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    transition(() => recordOutside(root, id, { by: options.get('by') ?? gitUserName(root), skip: flags.has('--skip'), note: options.get('note') }));
    break;
  }
  case 'review': {
    const cap = positionals.find((p) => /^CAP-\d+$/.test(p));
    const root = resolve(positionals.find((p) => p !== cap) ?? '.');
    transition(() => openReview(root, { scope: flags.has('--project') ? 'project' : cap, mode: options.get('mode'), by: options.get('by') ?? gitUserName(root), surfaces: (options.get('surface') ?? '').split(',').filter(Boolean) }));
    break;
  }
  case 'glance': {
    const id = positionals.find((p) => /^SL-\d+$/.test(p));
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    transition(() => glance(root, id, { by: options.get('by') ?? gitUserName(root), skip: flags.has('--skip') }));
    break;
  }
  case 'reread': {
    const ids = positionals.filter((p) => /^SL-\d+$/.test(p));
    const root = resolve(positionals.find((p) => !/^SL-\d+$/.test(p)) ?? '.');
    transition(() => reread(root, { ids, all: flags.has('--all'), by: options.get('by') ?? gitUserName(root) }));
    break;
  }
  case 'approve-debt':
    transition(() => approveDebt(dirAt(1), positionals[0], { by: options.get('by') ?? gitUserName(dirAt(1)), accept: options.get('accept'), drop: flags.has('--drop'), reason: options.get('reason') }));
    break;
  case 'schedule-debt':
    transition(() => scheduleDebt(dirAt(1), positionals[0], options.get('slice')));
    break;
  case 'decide-addition':
    transition(() => {
      const ids = positionals.filter((p) => /^ADD-\d{3}$/.test(p));
      const root = resolve(positionals.find((p) => !/^ADD-\d{3}$/.test(p)) ?? '.');
      const by = options.get('by') ?? gitUserName(root);
      const list = (v) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
      const hint = () => {
        const left = (loadProject(root).additions?.data.additions ?? []).filter((a) => a.decision === 'pending').length;
        if (!left) console.error('Every addition is decided. Next: apply the cuts (/pp-design cuts) if any were cut, then write the constitution with `ppc constitution`.');
      };
      if (flags.has('--accept-recommended') || options.has('but-cut') || options.has('but-keep')) {
        const done = decideAddition(root, null, { acceptRecommended: flags.has('--accept-recommended'), by, cut: list(options.get('but-cut')), keep: list(options.get('but-keep')), reason: options.get('reason') });
        hint();
        return done;
      }
      const done = decideAddition(root, ids.length === 1 ? ids[0] : ids, { decision: flags.has('--cut') ? 'cut' : flags.has('--keep') ? 'keep' : undefined, by, reason: options.get('reason'), alone: flags.has('--alone') });
      hint();
      return done;
    });
    break;
  case 'additions': {
    const list = loadProject(dirAt(0)).additions?.data.additions;
    process.stdout.write(list?.length ? renderAdditions(list) : 'There are no additions to review (no .architect/additions.yaml, or it is empty).\n');
    break;
  }
  case 'rubric': {
    const wanted = positionals[0];
    if (wanted && !Object.hasOwn(SURFACES, wanted)) {
      console.error(`unknown surface ${wanted}; the surfaces are ${Object.keys(SURFACES).join(', ')}`);
      process.exit(1);
    }
    process.stdout.write(renderRubric(wanted ? [wanted] : undefined));
    break;
  }
  case 'standards': {
    const only = STANDARD_IDS.has(positionals[0]) ? positionals[0] : undefined;
    const dir = positionals[only ? 1 : 0];
    if (dir && !existsSync(dir)) {
      console.error(`unknown standard ${dir}: use ${[...STANDARD_IDS.keys()].join(', ')}`);
      process.exit(2);
    }
    const root = resolve(dir ?? '.');
    const model = loadProject(root);
    if (!model.blueprint) {
      console.error('there is no design yet (.architect/blueprint.yaml); the standards are decided after it');
      process.exit(1);
    }
    const facts = model.facts ?? projectFacts(root);
    process.stdout.write(renderStandards(model.standards?.data?.standards ?? [], recommend(model.blueprint.data, facts), { bp: model.blueprint.data, facts, only }));
    break;
  }
  case 'decide-standard':
    transition(() => {
      const id = positionals.find((p) => STANDARD_IDS.has(p));
      const other = positionals.find((p) => p !== id);
      if (other && !existsSync(resolve(other))) throw new LifecycleError(`unknown standard ${other}; the standards are ${[...STANDARD_IDS.keys()].join(', ')}`);
      const root = resolve(other ?? '.');
      return decideStandard(root, id, { acceptRecommended: flags.has('--accept-recommended'), by: options.get('by') ?? gitUserName(root), codeScanner: options.get('code-scanner'), command: options.get('command'), adopt: options.get('adopt'), details: options.get('details'), measure: options.get('measure'), tools: options.get('tools')?.split(',').map((t) => t.trim()).filter(Boolean), addTool: options.get('add-tool'), measureNone: flags.has('--measure-none'), deploy: options.get('deploy'), verify: options.get('verify'), rollback: options.get('rollback'), ready: options.get('ready'), errors: options.get('errors'), alerts: options.get('alerts'), later: flags.has('--later'), trigger: options.get('trigger'), notNeeded: flags.has('--not-needed'), reason: options.get('reason') });
    });
    break;
  case 'tools': {
    const root = dirAt(0);
    const model = loadProject(root);
    if (!model.blueprint) {
      console.error('there is no design yet (.architect/blueprint.yaml); the tools are decided after it');
      process.exit(1);
    }
    if (flags.has('--catalog')) {
      const role = options.get('for');
      if (role !== undefined && !ROLES.some((r) => r.id === role)) {
        console.error(`unknown role ${role}; the roles are ${ROLES.map((r) => r.id).join(', ')}`);
        process.exit(2);
      }
      const catalog = readCatalog({ home: homedir() });
      const found = catalog && searchCatalog(catalog, { role, words: options.get('search') });
      process.stdout.write(flags.has('--json') ? `${JSON.stringify({ here: Boolean(catalog), ...(found ?? { total: 0, plugins: [] }) }, null, 2)}\n` : renderCatalog(found));
      break;
    }
    if (flags.has('--run-checks')) {
      // each check is a command the person recorded with the tool; run in the project, two minutes at most
      const results = checkTools(model, (command) => {
        const r = spawnSync('sh', ['-c', command], { cwd: root, encoding: 'utf8', timeout: 120000 });
        return r.error && r.status === null ? null : r;
      });
      process.stdout.write(renderChecks(results));
      if (results.some((x) => x.state === 'failed')) process.exit(1);
      break;
    }
    process.stdout.write(flags.has('--have') ? renderHave(readInventory({ home: homedir(), root })) : renderTools(model, readInventory({ home: homedir(), root })));
    break;
  }
  case 'maturity': {
    const root = dirAt(0);
    const id = options.get('component');
    const needsOne = flags.has('--worksheet') || options.has('record') || flags.has('--propose-debt') || flags.has('--list') || options.has('file');
    if (needsOne && !id) {
      console.error('ppc maturity: --worksheet, --record, --propose-debt, --list and --file are about one component; give --component <id>. Nothing was done.');
      process.exit(2);
    }
    try {
      if (flags.has('--worksheet')) {
        const part = options.has('part') ? Number(options.get('part')) : 1;
        process.stdout.write(`${JSON.stringify(maturityWorksheet(root, id, { all: flags.has('--all'), part }), null, 2)}\n`);
      } else if (options.has('record')) {
        const out = recordMaturity(root, id, JSON.parse(readFileSync(resolve(options.get('record')), 'utf8')));
        console.log(`${out.recorded} answers recorded in ${out.file}; ${out.kept} kept from before, ${out.dropped} dropped (their code is gone).`);
        for (const r of out.rejected) console.log(`Evidence that does not hold, counted as a fail: ${r.id} (${r.why})`);
      } else if (flags.has('--propose-debt')) {
        const ids = proposeMaturityDebt(root, id);
        if (!ids.length) console.log(`Nothing to propose: ${id} has no findings without an open maturity entry of their kind.`);
        const model = loadProject(root);
        for (const d of ids) {
          const e = model.debt.flatMap((x) => x.data.entries).find((x) => x.id === d);
          console.log(`Proposed ${d} (${e.kind}): ${e.title}`);
        }
      } else if (id) {
        const report = maturityReport(root, id);
        const paths = loadProject(root).blueprint.data.components.find((c) => c.id === id).paths ?? [];
        if (flags.has('--json')) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
        else if (options.has('file')) {
          const text = renderFile(report, options.get('file'));
          if (!text) throw new Error(`${options.get('file')} is not a file of ${id} that git tracks`);
          process.stdout.write(text);
        } else process.stdout.write(renderReport(report, { paths, list: flags.has('--list') }));
      } else {
        process.stdout.write(flags.has('--json') ? `${JSON.stringify(maturityOverview(root), null, 2)}\n` : renderOverview(maturityOverview(root)));
      }
    } catch (error) {
      console.error(`ppc maturity: ${error.message}`);
      process.exit(1);
    }
    break;
  }
  case 'decide-tool':
    transition(() => {
      const roles = new Set(ROLES.map((r) => r.id));
      const role = positionals.find((p) => roles.has(p));
      if (options.get('use') !== undefined || options.get('roles') !== undefined) {
        // several roles at once, as the panel offers them (`ppc ask tools`)
        if (role || options.get('adopt') !== undefined || flags.has('--later')) throw new LifecycleError('--roles and --use decide several roles at once; they do not go with a single role, --adopt or --later');
        const dir = resolve(positionals[0] ?? '.');
        return decideTools(dir, { by: options.get('by') ?? gitUserName(dir), roles: options.get('roles')?.split(',').map((r) => r.trim()).filter(Boolean), notNeeded: flags.has('--not-needed'), reason: options.get('reason'), use: options.get('use') });
      }
      const other = positionals.find((p) => p !== role);
      if (other && !existsSync(resolve(other))) throw new LifecycleError(`unknown role ${other}; the roles are ${[...roles].join(', ')}`);
      const root = resolve(other ?? '.');
      return decideTool(root, role, { by: options.get('by') ?? gitUserName(root), adopt: options.get('adopt'), kind: options.get('kind'), source: options.get('source'), pinned: options.get('pinned'), access: options.get('access'), accessReason: options.get('access-reason'), check: options.get('check-command'), add: flags.has('--add'), remove: options.get('remove'), later: flags.has('--later'), trigger: options.get('trigger'), notNeeded: flags.has('--not-needed'), reason: options.get('reason') });
    });
    break;
  case 'change-request': {
    const list = (v) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
    transition(() => openChange(dirAt(0), { slice: options.get('slice'), standard: options.get('standard'), design: flags.has('--design'), title: options.get('title'), problem: options.get('problem'), proposal: options.get('proposal'), components: list(options.get('component')), adrs: list(options.get('adr')), qas: list(options.get('qa')), budgets: flags.has('--budgets') }));
    break;
  }
  case 'decide-change':
    transition(() => decideChange(dirAt(1), positionals[0], { decision: flags.has('--accept') ? 'accept' : flags.has('--reject') ? 'reject' : undefined, by: options.get('by') ?? gitUserName(dirAt(1)), reason: options.get('reason') }));
    break;
  case 'apply-change':
    transition(() => applyChange(dirAt(1), positionals[0]));
    break;
  case 'approve-red':
    transition(() => approveRed(dirAt(0), options.get('by') ?? gitUserName(dirAt(0))));
    break;
  case 'change-tests': {
    const id = positionals.find((p) => /^SL-\d+$/.test(p));
    const root = resolve(positionals.find((p) => p !== id) ?? '.');
    transition(() => {
      const done = changeTests(root, id, { reason: options.get('reason'), by: options.get('by') ?? gitUserName(root) });
      dropLeft(root); // what its chat asked was asked before this
      return done;
    });
    break;
  }
  case 'refactor':
    transition(() => toRefactor(dirAt(0)));
    break;
  case 'keep':
    transition(() => keepCommits(dirAt(1), positionals[0]));
    break;
  case 'finish':
    transition(() => {
      const file = options.get('audit');
      if (!file) throw new LifecycleError('--audit <file.json> is required');
      let input;
      try {
        input = JSON.parse(readFileSync(resolve(file), 'utf8'));
      } catch (e) {
        throw new LifecycleError(`cannot read the audit file: ${e.message}`);
      }
      // A human records an exception on the command line; an agent is not allowed to (the guard blocks these flags). Written into the
      // audit file the same reasons would skip that question, so they come from the flags only (docs/enforcement.md, R3).
      for (const [field, flag] of [['budget_override_reason', '--budget-reason'], ['mutation_override_reason', '--mutation-reason'], ['suite_override_reason', '--tests-reason']]) {
        if (field in input) throw new LifecycleError(`the audit file has ${field}: an exception is the person's, and reaches ppc finish only as ${flag}, which they pick in the question panel (ppc ask <slice> ${flag} "<why>"). Remove it from the file. Nothing was done.`);
      }
      if (options.get('budget-reason')) input.budget_override_reason = options.get('budget-reason');
      if (options.get('mutation-reason')) input.mutation_override_reason = options.get('mutation-reason');
      if (options.get('tests-reason')) input.suite_override_reason = options.get('tests-reason');
      const root = dirAt(1);
      return finish(root, positionals[0], input, { by: gitUserName(root) });
    });
    {
      // the slice is closed; with the map on, redraw it. A map that fails is a warning: it never reopens the slice.
      const root = dirAt(1);
      const model = loadProject(root);
      const changes = changesOf(root, model, positionals[0]);
      if (changes) console.log(`\n${renderChanges(positionals[0], changes)}\n`);
      const drawn = redrawAfterClose(root, model, validateModel(model));
      if (drawn.drawn) console.log(`Map updated: ${drawn.page}${drawn.opened ? ' (opened in the browser)' : ''}`);
      else if (drawn.error) console.error(`warning: the slice is closed, but the map was not redrawn:\n${drawn.error}`);
    }
    break;
  case 'mutation':
    if (flags.has('--restore')) {
      const back = putBack(dirAt(0));
      console.log(!back ? 'No mutation run was cut here: there is nothing to put back.' : back.files.length ? `Put back as before that run: ${back.files.join(', ')}. What they had is in ${back.found}` : 'The files are as they were before that run.');
      break;
    }
    if (flags.has('--setup') || flags.has('--check')) {
      const root = dirAt(0);
      const model = loadProject(root);
      if (flags.has('--setup')) {
        process.stdout.write(renderSetup(root, toolsNeeded(root, globsOf(model)), { command: mutationCommand(model) }));
        break;
      }
      const held = heldBy(root);
      if (held) {
        console.error(held);
        process.exit(1);
      }
      const done = checkSetup(root, { files: options.get('files')?.split(',').filter(Boolean), command: mutationCommand(model), globs: globsOf(model) });
      process.stdout.write(renderCheck(done));
      if (!done.ok) process.exitCode = 1;
      break;
    }
    if (flags.has('--closed')) {
      const root = dirAt(0);
      const ids = closedNow(root, { since: options.get('since'), main: options.get('main') });
      if (flags.has('--list')) {
        console.log(ids.join(' '));
        break;
      }
      const done = measureClosed(root, ids);
      process.stdout.write(done.text);
      if (!done.ok) process.exitCode = 1;
      break;
    }
    transition(() => mutate(dirAt(0), { files: options.get('files')?.split(',').filter(Boolean), slice: options.get('slice') }));
    break;
  // both run a command of the project: a person picks them in the panel (`ppc ask deploy`, `ppc ask rollback`)
  case 'deploy':
  case 'rollback': {
    const root = dirAt(command === 'deploy' ? 1 : 0);
    const by = options.get('by') ?? gitUserName(root);
    transition(() => {
      const done = command === 'deploy' ? deploy(root, positionals[0], { by }) : rollback(root, { by });
      if (!done.ok) process.exitCode = 1;
      return done;
    });
    break;
  }
  case 'incidents': {
    const root = dirAt(0);
    try {
      const from = options.has('from') ? readFileSync(options.get('from'), 'utf8') : undefined;
      if (options.has('lesson')) {
        console.log(recordLesson(root, options.get('lesson'), { gap: options.get('gap'), component: options.get('component'), title: options.get('title'), cost: options.get('cost'), why: options.get('why') }).text);
      } else if (options.has('record')) {
        const done = recordIncident(root, options.get('record'), { from, component: options.get('component'), title: options.get('title'), cost: options.get('cost'), why: options.get('why'), with: options.get('with') });
        console.log(done.text);
      } else {
        const found = incidents(root, loadProject(root), { from });
        process.stdout.write(flags.has('--json') ? `${JSON.stringify(found, null, 2)}\n` : renderIncidents(found));
      }
    } catch (error) {
      if (!(error instanceof LifecycleError) && !error.code) throw error;
      console.error(error.code ? `ppc incidents: ${options.get('from')} cannot be read (${error.code})` : error.message);
      process.exit(options.has('record') || options.has('lesson') ? 1 : 2);
    }
    break;
  }
  case 'releases': {
    const root = dirAt(0);
    if (!headSha(root)) {
      console.error('ppc releases: this is not a git repository with a commit');
      process.exit(1);
    }
    const state = releaseState(root);
    process.stdout.write(flags.has('--json') ? `${JSON.stringify(state, null, 2)}\n` : renderReleases(state));
    break;
  }
  case 'secrets': {
    const root = dirAt(0);
    const pushing = options.has('pre-push');
    const range = pushing ? pushRange(root, options.get('pre-push'), readFileSync(0, 'utf8')) : options.has('since') ? newRange(root, options.get('since'), options.get('main')) : undefined;
    if (range === null) break;
    const found = scanSecrets(root, range);
    process.stderr.write(renderSecrets(found));
    if (pushing && found.state === 'found') console.error('The push was stopped.');
    // before a push nobody can look for the person, so it goes on with the warning; a CI has to look
    process.exitCode = { none: 0, found: pushing ? PUSH_STOPPED : 1, unknown: pushing ? 0 : 3 }[found.state];
    break;
  }
  case 'dependencies': {
    const found = scanDependencies(dirAt(0));
    process.stdout.write(renderDependencies(found));
    process.exitCode = { none: 0, nothing: 0, found: 1, unknown: 3 }[found.state];
    break;
  }
  case 'allow-secret': {
    const root = dirAt(1);
    const by = options.get('by') ?? gitUserName(root);
    const why = secretProblem(positionals[0]) || (!by ? 'say who allows it (--by), or set git config user.name' : (options.get('reason') ?? '').trim().length < 10 ? '--reason needs at least 10 characters: why it is not a secret' : '');
    if (why) {
      console.error(`ppc allow-secret: ${why}`);
      process.exit(1);
    }
    console.log(allowSecret(root, positionals[0], { by, reason: options.get('reason') }));
    break;
  }
  case 'release-check': {
    const root = dirAt(0);
    const model = loadProject(root);
    const why = cannotCheck(root, model);
    if (why) {
      console.error(`ppc release-check: ${why}`);
      process.exit(2);
    }
    const facts = releaseFacts(root, model, validateModel(model));
    process.stdout.write(flags.has('--json') ? `${JSON.stringify(facts, null, 2)}\n` : renderRelease(facts));
    process.exitCode = facts.holds_up ? 1 : 0;
    break;
  }
  case 'next':
  case 'overview': {
    const root = dirAt(0);
    const model = loadProject(root);
    const findings = validateModel(model);
    if (!model.blueprint) {
      // set up, no design yet: the first step, not an error (`ppc validate` still reports the missing files)
      if (command === 'next' && designState(root) === 'no-design') {
        process.stdout.write(renderNext(noDesignNext()));
        break;
      }
      report(findings);
      process.exit(1);
    }
    if (command === 'overview') {
      process.stdout.write(overview(model, findings));
      break;
    }
    // not a git repository: the phase alone decides, as if no commit had been made yet
    const subjects = gitSubjects(root);
    const next = nextSteps(model, subjects, findings.filter((f) => f.severity === 'error'), nextFacts(root, model));
    const warnings = [skillsWarning(root, skillCommands(next)), ciWarning(root)].filter(Boolean);
    process.stdout.write(flags.has('--json') ? `${JSON.stringify({ ...nextJson(next), map: mapStatus(root, model), ...(warnings.length ? { warnings } : {}) }, null, 2)}\n` : warnings.map((w) => `${w}\n\n`).join('') + renderNext(next) + (mapLine(root, model) ? `\n${mapLine(root, model)}` : ''));
    break;
  }
  case 'map': {
    const root = dirAt(0);
    if (flags.has('--on') && flags.has('--off')) {
      console.error('ppc map: --on and --off together; pick one. Nothing was done.');
      process.exit(2);
    }
    const place = options.get('descriptions');
    if (place !== undefined && !DESCRIPTION_PLACES.includes(place)) {
      console.error(`ppc map: --descriptions takes shared or clone, not "${place}". Nothing was done.`);
      process.exit(2);
    }
    if (flags.has('--on') && place === undefined) {
      // a person decides where the descriptions live: ask once, here, before anything is turned on
      const recommended = recommendedDescriptions(root);
      console.error([
        'ppc map --on: say where the descriptions of the files live. Nothing was turned on. Ask the person:',
        '  --descriptions shared   in .sddpp/map/descriptions, in git: written once for the whole team, reviewed in pull requests',
        '  --descriptions clone    in floorplan/, out of git: nothing enters the repository, and each clone writes its own (tokens each time)',
        `Recommended: ${recommended} (${recommended === 'shared' ? 'the project has a remote, so others may work on it' : 'no remote: one person, one clone'}).`,
      ].join('\n'));
      process.exit(2);
    }
    if (flags.has('--on') || flags.has('--off') || place !== undefined) {
      const before = readMapSettings(root);
      if (!flags.has('--on') && !flags.has('--off') && !before.html) {
        console.error('ppc map: the map is off; turn it on with ppc map --on --descriptions <shared|clone>. Nothing was done.');
        process.exit(2);
      }
      const html = flags.has('--off') ? false : true;
      const s = writeMapSettings(root, { html, open: flags.has('--on') ? flags.has('--open') : before.open, descriptions: place ?? before.descriptions });
      if (s.descriptions === 'shared' && before.descriptions !== 'shared') shareDescriptions(root);
      console.log(s.html
        ? `The map is on: each slice that closes redraws it, the session start redraws it when it is behind, and \`ppc next\` gives its link${s.open ? '; the browser opens it when a slice closes' : ''}.\nDescriptions: ${s.descriptions === 'shared' ? `shared, in ${SHARED_DESCRIPTIONS} (commit them with the rest of .sddpp/)` : 'per clone, in floorplan/descriptions (out of git)'}.\nDraw it now: ppc map --html`
        : `The map is off: nothing in the flow draws it. \`ppc map\` still draws it when asked.${existsSync(join(root, SHARED_DESCRIPTIONS)) ? ` The shared descriptions stay in ${SHARED_DESCRIPTIONS}; delete them if they should leave git.` : ''}`);
      break;
    }
    const model = loadProject(root);
    const findings = validateModel(model);
    if (!model.blueprint) {
      report(findings);
      process.exit(1);
    }
    const map = mapModel(model, findings);
    if (flags.has('--stdout')) {
      process.stdout.write(renderMermaid(map));
      break;
    }
    // --page-only is what the session start runs: map.md is in git, and rewriting it there leaves every worktree with a change (PAR-14)
    if (!flags.has('--page-only')) for (const file of writeMap(root, map)) console.log(`Map written: ${file}\n  ${join(root, file)}`);
    if (flags.has('--describe')) {
      try {
        const result = describeFloorplan(root, model, { shared: readMapSettings(root).descriptions === 'shared' });
        warnConflicts(result.conflicts);
        if (result.nothingToDo || !result.worksheets?.length) {
          console.log('Every file and route has a description.');
          break;
        }
        console.log(`${result.totals.files} files and ${result.totals.routes} routes have no description yet. Each worksheet says what they define and who uses them:`);
        for (const w of result.worksheets) console.log(`  ${w.worksheet} -> ${w.descriptions}  (${w.node}: ${w.files} files, ${w.routes} routes)`);
        console.log(`Fill each \`description\` and improve each \`name\` in those files, without changing their keys, following\n  ${DESCRIPTIONS_GUIDE}\nthen draw the map again: ppc map --html`);
      } catch (error) {
        console.error(error.message);
        process.exit(1);
      }
      break;
    }
    // --open alone draws the page it opens (F-T22: it used to write map.md and open nothing)
    if (flags.has('--html') || flags.has('--open')) {
      try {
        const { page, descriptions, conflicts } = drawMap(root, model);
        warnConflicts(conflicts);
        const opened = flags.has('--open') && openPage(join(root, page));
        console.log(`Interactive map written: ${page}\n  ${join(root, page)}${opened ? '\n  (opened in the browser)' : ''}`);
        if (descriptions?.total) {
          const review = descriptions.review ? `; ${descriptions.review} to review because the code changed` : '';
          const todo = descriptions.described < descriptions.total || descriptions.review ? ' To write them: ppc map --describe' : '';
          console.log(`Descriptions: ${descriptions.described} of ${descriptions.total} files${review}.${todo}`);
        }
        console.log('To ask questions about the code from the map: node floorplan/serve.mjs (Claude Code CLI, read-only tools)');
      } catch (error) {
        console.error(error.message);
        process.exit(1);
      }
    }
    break;
  }
  case 'constitution': {
    const root = dirAt(0);
    try {
      if (flags.has('--check')) {
        const problems = checkConstitution(root);
        problems.forEach((p) => console.error(p));
        process.exit(problems.length ? 1 : 0);
      }
      const { file, status } = writeConstitution(root);
      console.log(`${file}: ${status}`);
    } catch (error) {
      if (!(error instanceof ConstitutionError)) throw error;
      console.error(error.message);
      process.exit(1);
    }
    break;
  }
  case 'session':
    process.stdout.write(flags.has('--compact') ? compactInstructions(dirAt(0)) : sessionContext(dirAt(0)));
    break;
  case 'contract': {
    const suite = resolve(new URL('../../..', import.meta.url).pathname);
    console.log(`schemas: ${join(suite, 'contract/v0.1/schemas')}\ndocument: ${join(suite, 'docs/contract-v0.1.md')}\nexample: ${join(suite, 'examples/todo-app')}\ndesign guide: ${join(suite, 'architect-pp/extension/design-guide.md')}`);
    break;
  }
  case 'init': {
    const root = dirAt(0);
    const suite = resolve(new URL('../../..', import.meta.url).pathname);
    const probe = (cmd, args, opts = {}) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: opts.cwd, timeout: 30000 });
      return r.error ? null : r;
    };
    const env = { suite, probe, nodeVersion: process.versions.node, pathDirs: (process.env.PATH ?? '').split(':').filter(Boolean), home: homedir(), specify: options.get('specify') ?? 'specify' };
    const opts = { shim: flags.has('--shim'), allowUntested: flags.has('--allow-untested'), update: flags.has('--update') };
    const run = (command, cwd) => spawnSync(command[0], command.slice(1), { cwd, encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'] });
    try {
      if (flags.has('--copy')) {
        console.log(makeCopy(root, env, { run }));
        break;
      }
      if (!flags.has('--apply')) {
        const p = installPlan(root, env, opts);
        process.stdout.write(renderPlan(p));
        process.exit(p.blocked.length ? 1 : 0);
      }
      const { ran, plan: after } = apply(root, env, { ...opts, run });
      console.log(ran.length ? `ran: ${ran.join(', ')}` : 'nothing to do');
      process.stdout.write(renderPlan(after, { applied: true }));
      process.exit(after.checks.some((c) => c.status !== 'ok' && ['guard-script', 'guard-hook', 'specify-project'].includes(c.id)) ? 1 : 0);
    } catch (error) {
      if (!(error instanceof InstallError)) throw error;
      console.error(error.message);
      process.exit(1);
    }
    break;
  }
  case 'prompt':
    transition(() => {
      const [first] = positionals;
      const named = /^SL-\d{3,}$/.test(first ?? '') ? first : undefined;
      const root = resolve(positionals[named ? 1 : 0] ?? '.');
      const { slice, task } = resolveTarget(loadProject(root), named, options.get('task'));
      if (flags.has('--stdout')) {
        const parts = buildPrompts(loadProject(root), slice, task);
        return { text: Object.values(parts).filter(Boolean).join('\n---\n\n').trimEnd() };
      }
      const { files } = writePrompts(root, slice, task, { force: flags.has('--force') });
      return { text: `${slice} ${task}: wrote\n${files.map((f) => `  ${f}`).join('\n')}\nThey are yours to edit or ignore.` };
    });
    break;
  case 'status':
    console.log(status(dirAt(0)).text);
    break;
  default:
    process.stderr.write(USAGE);
    process.exit(command ? 2 : 0);
}
