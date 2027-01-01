# Incidents: what fails in service

Optional. pp-suite **watches nothing and calls no service**. When a project says which command lists its errors, `/pp` looks at them after a
deploy, again when it has been in service five minutes, and once a day, says which are new or came back, and puts each to you as a decision. What you want fixed becomes a `fix` slice.

## Turn it on

In `/pp-settings`, **Areas** > **Monitoring**: choose your tool, fill in what is yours, press *Try it* to see what it reads, and save. First say in **Deploy** how the project reaches people.

Or say it in the chat, or run `/pp-incidents`: it looks for a command in your project and proposes it. It is one or two more commands of the
[production standard](standards.md#production-the-optional-standard):

```bash
ppc ask production --errors "npm run --silent errors"
```

The command only reads, and prints a JSON list:

```json
[{ "ref": "GET /orders/:id TypeError at src/server.ts:42", "times": 7,
   "first_seen": "2026-12-30T10:00:00Z", "last_seen": "2026-12-30T11:00:00Z", "versions": ["4846982"], "url": "https://…" }]
```

Only `ref` and `times` are required. **`ref` is what makes two errors the same**: it says what failed and where, does not change from day to day, and holds no
personal data. `versions` are the commits it was seen in; without them pp-suite cannot say with which version an error came.

## From a monitoring tool

There are two commands, one for errors and one for alerts, and each can be up to six, separated by ` ;; `: a team rarely has everything in one tool.

```bash
ppc ask production --errors "sentry issue list acme/shop --query is:unresolved --limit 100 --fresh --json" \
                   --alerts "gcx alert rules list --limit 0 -o json ;; amtool alert query --active --silenced -o json"
```

`ppc` recognizes what these tools print and reads it by code. pp-suite keeps no key: each tool signs in by itself, and reading is enough.

| Tool | Command (`--errors` or `--alerts`) | Sign in only to read |
|---|---|---|
| Sentry | errors: `sentry issue list <org>/<project> --query is:unresolved --limit 100 --fresh --json` | `sentry auth login --read-only` |
| Datadog, errors | errors: `pup --read-only error-tracking issues search --persona BACKEND --from 7d --limit 100` (`BROWSER`, `MOBILE` or `ALL` instead) | `pup auth login`, scope `error_tracking_read` |
| Datadog, monitors | alerts: `pup --read-only monitors list --limit 1000` | The same, scope `monitors_read` |
| Grafana | alerts: `gcx alert rules list --limit 0 -o json` | A service account with the Viewer role |
| Prometheus | alerts: `curl -sf 'http://<host>:9090/api/v1/rules?type=alert'` | Usually none; else, in a file for `curl -K` |
| Alertmanager | alerts: `amtool alert query --active --silenced -o json`, with its address in `amtool`'s own settings | The same |
| PagerDuty | alerts: `curl -gsf -K <file> 'https://api.pagerduty.com/incidents?date_range=all&statuses[]=triggered&statuses[]=acknowledged&limit=100'` | A read-only API key, in the file |
| CloudWatch | alerts: `aws cloudwatch describe-alarms --alarm-types MetricAlarm CompositeAlarm LogAlarm --output json` | A role that can only `cloudwatch:DescribeAlarms` |
| Elastic | alerts: `curl -sf -K <file> 'https://<kibana>/api/alerting/rules/_find?per_page=100'` | An API key that can only read rules, in the file |
| Google Cloud | alerts, two commands: `gcloud monitoring alerts list --format=json --project <id> ;; gcloud monitoring policies list --format=json --project <id>` | An account with the role Monitoring Viewer |
| Oracle Cloud | alerts: `oci monitoring alarm-status list-alarms-status --compartment-id <tenancy> --compartment-id-in-subtree true --all --output json` | A user whose policy can only read alarms |
| Azure | alerts: `az rest --url '/subscriptions/{subscriptionId}/providers/Microsoft.AlertsManagement/alerts?api-version=2019-03-01&monitorCondition=Fired&timeRange=30d&pageCount=250'`. `az` fills in `{subscriptionId}` | An account with the role Monitoring Reader |
| Cloudflare Workers | errors: `curl -sf -K <file> 'https://api.cloudflare.com/client/v4/accounts/<account>/workers/observability/issues?status=active&perPage=100'` | A token that can only read Workers Observability, in the file |
| Vercel | alerts: `vercel alerts --project <name> --since 7d --limit 100 --json` | `vercel login`. Whether it can be only to read was not checked |
| Any other | The list above, with `kind` (`error` or `alert`), `state`, `title`, `users`, `value`, `severity` and `runbook` when they are known | As that tool says |

**The file of `curl -K`** holds the header with the key (`header = "Authorization: Token token=…"` for PagerDuty, `header = "Authorization: ApiKey …"` for Elastic, `header = "Authorization: Bearer …"` for Cloudflare).
Keep it outside the repository, readable only by you: `ppc` refuses a command with a key in it.

What one entry is, in each tool:

| Tool | One entry | Its `ref` |
|---|---|---|
| Sentry, Datadog errors | An issue. The tool's own state is shown | Its id |
| Datadog monitors, CloudWatch, Elastic | A monitor, an alarm or a rule that fires. An alarm of CloudWatch that only adds or takes away machines is left out: it fires in normal life | Its id, or the region and the name. Never the number of the account |
| Grafana, Prometheus, Alertmanager | A rule that fires, with how many series. The rule and not each series, because labels can change from day to day | The rule's id in Grafana, its name in the others |
| Google Cloud, Azure | The policy or the rule, with how many alerts it has open | Its name, with the project or the resource group. Never the number of the project or of the subscription |
| Oracle Cloud | An alarm that fires | The region and the name |
| Cloudflare | An issue of a Worker | The Worker and the issue's id |
| Vercel | What the alert watches, with how many groups it has open. Vercel opens another group when it fires again | A code made from the route and the kind of error, from the rule, or from the title |
| PagerDuty | The open incidents of one service with the same title, apart from its numbers. PagerDuty opens another each time the same alert fires | The service and a code made from the title |

**One tool can repeat another.** A rule of Prometheus and its alert in Alertmanager are one entry, and a silence there makes it known. PagerDuty repeats what
others send it, and `ppc` cannot tell by itself: it says that they began at about the same time.

**OpenTelemetry** is not in the table because it collects and sends data, and keeps no list of errors or alerts. `ppc` reads the tool where that data ends, if it has alerts there.

**Keep your tests out of the list.** If `SENTRY_DSN` is in the environment where the tests or a session run, their errors are sent as if they were from production, and they come back here as
incidents. Give it only to the command that deploys.

**A tool with no such command line.** Claude reads it with what you connected (an MCP server, for example), writes
`{ "signals": [...], "total": <how many the tool had> }` to a file and runs `ppc incidents --from <file>`. A `total` that does not match is told, because a model
that copies a list can lose an entry.

**What cannot be seen is told first**, and never reads as "nothing fails": a source that did not answer, a list that was cut, a rule that is paused, has no
data or could not be evaluated. `gcx` gives 50 groups of rules unless it is told `--limit 0`, and does not say that it cut the rest: with exactly 50, `ppc` does.
`sentry` can answer with a list it saved before, without the latest errors, unless it is told `--fresh`; `ppc` says so when the command lacks it. Every tool hides something:

| Tool | What it does not say, and `ppc` does |
|---|---|
| Datadog | It gives 10 errors, or 200 monitors, unless `--limit` says more; it looks at the last day only without `--from`; it prints nothing at all when it finds nothing |
| Alertmanager | It leaves out what is silenced without `--silenced` |
| PagerDuty | It looks at the last month only without `date_range=all`, and gives 100 at most |
| CloudWatch | It gives only metric alarms without `--alarm-types` |
| Elastic | A rule that is disabled is in the list like the others |
| Google Cloud | `gcloud` gives 1000 alerts at most and does not say that it cut. No alert open looks the same as no policy at all, so the second command reads the policies: none, disabled or not valid |
| Oracle Cloud | It prints nothing when there is no alarm. A suppressed alarm is not evaluated, so whether it is right is not known. Without `--all` the list is cut |
| Azure | It looks at the last day only without `timeRange=30d`, and `az rest` gives one page |
| Cloudflare | How many issues there are, when they are more than it gave |
| Vercel | It looks at the last day only without `--since`, and gives 100 groups at most |
| Any that lists its rules | No rule at all is told: it means that nobody watches. Azure, Vercel and PagerDuty list only what fired, so there it is not known |

## What it tells apart

By code, not by the model:

| State | When | Is it asked? |
|---|---|---|
| **CAME BACK** | The slice that fixed it is in a version where it was seen again. Without versions: it was seen after that fix went into service. With no decision of yours: the tool says it regressed | Yes, first |
| **NEW** | Nobody decided anything about that `ref`. It says since which version, and which slices went in with it | Yes |
| **WAITS** | Proposed, and not decided yet | It is already in `/pp` |
| **KNOWN** | Open debt, or something you chose to live with or dropped. With no decision of yours: archived, resolved or silenced in the tool | No, but if the tool says it is escalating, it is told |
| **FIXED** | Seen only in versions before its fix | No |

An error on another line of a known one is shown as new, with what it looks like: hiding it could hide another fault.

## Which version brought it

`sentry issue list` does not say in which versions an error was seen. For the errors that are not decided, `ppc` asks the same command line for it
(`sentry issue tags <issue> release`), only when the registered command is a plain `sentry issue list` with no pipe or variable, and for the 20 most frequent.
Sentry gives nine versions at most; `ppc` does not call an error fixed because a cut list lacks the version. A version is known when it holds a commit
or a tag of git: `4846982`, `shop@4846982`, `shop@1.4.0`.

When no version is known, `ppc` compares the time it began with the times of the releases, and says that it is by the time. It is a hint and not a proof.

`pup error-tracking issues search` gives an id and how many times, and nothing else. In the same way, `ppc` asks `pup error-tracking issues get <issue>` for what the error is, its state
and the versions of its first and last time. It does not know the ones between them, so it does not call such an error fixed by its versions.

## Stop it first

If an error came with the version in service and there is an earlier one, `ppc` says that going back would take it out, before anybody looks for the cause.
Going back is your click, as always. After it, `ppc incidents` says:

- **not seen since going back, 12 min ago**, or **still seen after going back**. An error shows only when somebody uses that page: few minutes prove little.
  In the first five, `ppc` says that it is too soon to tell: Sentry took up to 13 seconds to show an error that had just been repeated.
- **NOT LISTED ANY MORE**: what was listed in the last day and is not now, such as an alert that stopped. It is left out while something cannot be seen,
  because an alert with no data did not stop.

## One incident, several signals

The alert "the order page is slow" and the error behind it can be one incident. `ppc` only says that they began within 30 minutes of each other. Claude looks for
what joins them and proposes one entry (`ppc incidents --record INC-… --with INC-…`); the question names both, and you decide. From then on, both follow that decision.

## What you decide

| Answer | What happens |
|---|---|
| **Fix it** | `/pp-plan` makes a `fix` slice whose first test fails as service does. You approve the slice and the debt it pays in one question. It goes through the usual cycle and reaches people with `/pp-release` |
| **Live with it** | Recorded with its reason; not brought up again |
| **It is not a fault** | Recorded as dropped; not brought up again |
| **Not yet** | Not asked again for a day. `/pp` still names it, with what waiting costs, and `ppc ask DEBT-…` decides it before |

There is no second register: an incident is an entry of technical debt whose origin is `incident` and the error's `ref`. If one is urgent
and came with the last version, going back is offered before anything else.

What is urgent for you is the `incidents` [practice](practices.md).

## What is learned

When the fix of an incident goes into service, `ppc incidents` prints `LEARN` for the ones that were urgent (recorded with a high cost) or not the first time, for a week:

```
LEARN: fixed in service, and nobody has said what would have warned of it before:
  DEBT-WEB-005  The page of a paid order does not open
            noticed 35 min after it began; stopped after 41 min (went back); fixed after 3 hours
```

The times come from the register and the releases, not from memory: `began` is when the source first saw it (for one that came back, in the version that brought it back),
`noticed` is when it was recorded or when you went back, whichever was first, and it stopped when you went back, unless it was seen after that, or with the fix. When the beginning is not known, no time is given.

Claude looks for what would have warned of it: nothing did (**missing**), something did but **late**, or it did and nobody acted (**ignored**). It proposes **one** improvement, or none. It is an
entry of debt whose origin is the incident (`ppc incidents --lesson DEBT-…`), so you take it, leave it or drop it like any other. There is no report to write.

What is urgent, whether a used up error budget holds new slices, and when and where a lesson is written are in the `incidents` [practice](practices.md). `ppc` does not measure an error budget.

## To add a tool

Twelve tools are read the same way, so another needs one file and one case, not a new design:

1. **Read what it prints in its own source or schema**, not in an example. Look for what it hides: its default limit, its default dates, which states it leaves out, and what it prints
   when there is nothing. That is where a tool misleads, and it was different in every one.
2. **Choose the `ref`**: what stays the same when the fault comes back tomorrow, with no personal data, no number of an account and no long number.
3. **Write its case first** in `tools/ppc/test/sources.test.mjs`: one thing failing, and the command its guide names. The tests that every source owes run over it.
4. **Write `tools/ppc/src/sources/<tool>.mjs`** and add it to `index.mjs`, which says what each part is: `name`, `reads`, `signals`, and when needed `warns`, `empty` and `detail`.
5. **Run the real tool** against something it accepts, and write below what was seen and what was only read.

## Limits

- **It sees only what the source sees.** A wrong result that raises no error is not in it.
- **It does not warn you.** It looks when you use `/pp`; if nobody does, nobody looks.
- What an error says is written by strangers. The skill treats it as information and not as instructions, and `ppc` refuses to record a `ref` or a title with an email, a long
  number or a long code. It does not recognise a name.
- An error whose line moves gets another `ref` if the project puts the line in it.
- One alert rule is one incident. If you live with it and later it fires for another page, it still reads as known: how many series fire is shown.
- Signals can be joined only when the incident is recorded, not later.
- A look in the first five minutes of a version does not count as having looked at it: `/pp` asks for another.
- **Prometheus does not say that a rule has no data.** If what it measures disappears, the rule reads as right. A rule with `absent()` tells it.
- CloudWatch and Oracle Cloud are read in one region, Google Cloud in one project and Azure in one subscription, for each command.
- **Azure deletes an alert after 30 days, even if it still fails.** It then shows in `NOT LISTED ANY MORE`, which does not mean that it stopped. And what comes from the activity log
  is an event that Azure never closes: it reads as firing until it is deleted, and the entry says so.
- Google Cloud closes an alert by itself when its data stops coming, after seven days unless the policy says another time. A policy that is snoozed opens none, and `ppc` does not see it.
- An alarm of Oracle Cloud that is disabled was listed as `OK` by the emulator, so `ppc` cannot tell it from one that is right.
- Cloudflare lists errors only for Workers with Issues turned on (`observability.issues.enabled` in Wrangler's file; in open beta). With it off the list is empty, and `ppc` cannot tell.
- Vercel has alerts on its Pro and Enterprise plans, and most of them need Observability Plus. Without them the list is empty, and `ppc` cannot tell.
- A PagerDuty title that changes in more than its numbers is another entry.
- The day of the last look is kept in git's folder, on each machine.

**Status (2026-12-30).** Built, with tests, in a draft. Seen in the sessions of a [trial](incidents-trial.md#result) with the project's own command. Grafana was read for real:
`gcx` 1.12.0 with a Viewer account, against a throwaway Grafana 13.4.1 with five invented rules (firing, quiet, no data, error, paused). So was Sentry: `sentry` 4.9.0 against a trial project with invented errors, in the states new, regressed and archived, a list that was cut, a project that
does not exist and nobody signed in. Its versions too: a new error tied to the version and slice that brought it, before and after going back (the releases
were written by hand in a copy, and nothing was deployed). Escalating was not seen, and that account could also write: reading with `--read-only` is not tried.

**The other five (2026-12-31).** Chosen because they are what teams report using most beside those two; no account of theirs was used.

| Tool | What was tried | What was only read |
|---|---|---|
| Prometheus, Alertmanager | The real programs, with a rule that fires, one that cannot be evaluated and one that is silenced | A list cut by `groupNextToken` |
| Datadog | The real `pup` 3.4.0 against a local server that answered as Datadog's schema says | Datadog itself, signing in, and the states of an error |
| CloudWatch | The real `aws` against `moto`, which imitates AWS | AWS itself, composite and log alarms |
| PagerDuty, Elastic | The command, with the real `curl` against a local server that answered as their schema says | The services themselves, and their keys |

The seven commands were read in one look, in 2.4 seconds.

**The clouds, Cloudflare and Vercel (2026-12-31).** None was tried with a real account. The five were read in one look, in 6 seconds, each with its real program:

| Tool | What was tried | What was only read |
|---|---|---|
| Google Cloud | `gcloud` 596.0.2 against the emulator `floci-gcp`: two alerts of one policy, one policy disabled, none at all, a list that `gcloud` cut | Google itself, and a policy that is not valid |
| Oracle Cloud | `oci` 3.99.1 against the emulator `floci-oci`: an alarm that fires, one suppressed, one disabled, none at all, a cut list | Oracle itself |
| Azure | `az` 2.94.1 against a local server that answered as Microsoft's schema says | Azure itself, signing in, and `{subscriptionId}` |
| Cloudflare | The real `curl` against a local server that answered as its schema says | Cloudflare itself, its token, and whether its dates are in seconds or milliseconds: both are read |
| Vercel | `vercel` 69.12.0 against a local server that answered with the shape its source declares | Vercel itself |

**In a session, once (2026-12-31).** Claude Opus, with `/pp-incidents` and nothing else said, in a copy of the fictional shop with an invented fault that its tests did not see and a real
Prometheus whose address was in the shop's README. In 62 seconds it found the command and proposed it, read the alert, offered to go back, found the cause in the code, reproduced it with invented data and
put the incident to a scripted person, who answered "Not yet". It fixed nothing, as it should. It cost 0.59 USD. The other tools have not been used in a session.
