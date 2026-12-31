---
description: "STANDARDS: decide with the person how this project handles security, observability, git, CI, experience and code review, in the question panel"
---

## User input

```text
$ARGUMENTS
```

A standard (`security`, `observability`, `git`, `ci`, `experience`, `code-review` or `production`) to decide or change. Empty means every standard still undecided.

## What this step is

The design may say nothing about security, observability, branches, pull requests, CI or how it feels to use what is built, and nothing else asks. This step
asks. pp-suite does not prescribe the answer: a local app for one person and a team service need different things. It
makes sure each one is decided by the person, recorded in `.sddpp/standards.yaml`, and read by the rest of the flow (the
constitution, the slice cards, the build and the audit). See `docs/standards.md` in pp-suite.

## Rules

- **The person decides; you ask.** `ppc decide-standard` is human-only: the guard lets it through only when the person picked
  that exact command in the panel. Never write `.sddpp/standards.yaml` by hand.
- **Recommend, do not push.** `ppc standards` gives a recommendation and its reason, from the design and the repository. Say
  it, and say what the other choices cost. Lean to the smaller answer for a small project: a standard nobody needs is
  ceremony.
- **"Later" and "not needed" are good answers.** Deciding never holds the work up.
- **Experience also carries a measuring command and a list of tools.** After `experience` is decided, say that quality targets
  (performance, usability) are declared and not measured until the person gives a command (`ppc ask experience --measure "<command>"`;
  you may propose one that the project already has, such as a script in its `package.json`, and the person reads it before
  saying yes, because the audit of every slice will run it). Offer a list of tools the agent may use to look at or measure what was
  built, chosen from the kinds of component in the design, and ask it with `ppc ask experience --tools "<a,b>"`. Every name is
  **your suggestion, not verified by pp-suite**: say what each is and where it comes from. Both are optional; "none" is an answer.
- **Security may also turn on a scanner of the code.** Trivy needs no question: `ppc init` writes its workflow when the project has images,
  Terraform or Kubernetes in files. Semgrep looks at the project's own code, and only a person turns it on: offer it when `security` is `strict`,
  or when they ask, with `ppc ask security --code-scanner semgrep`. Say that it adds minutes of CI to each push, that it is wrong at times, and
  that it never stops anything: `/pp-audit` puts what is new to them. After a yes, `ppc init --apply --update` writes `pp-semgrep.yml`.
- **Code review runs Claude Code's own commands, and they cost tokens on every slice.** `light` runs `/code-review` at its low
  level before a feature or fix slice closes; `full` adds `/simplify` before the audit, which changes code. Say that cost
  when you recommend one; `none` is a fine answer for a small project whose tests are its review.
- **Production is optional.** Bring it up only when the person asks about deploying, or names it. Before asking, read what the project
  has (its `package.json` scripts, workflows, the platform's file, its README) and propose the commands that already exist; never invent
  one. Without any command, run `ppc ask production`. With them, `ppc ask production --deploy "<command>" --verify "<command>" --rollback
  "<command>" --errors "<command>" --alerts "<command>"`, leaving out what the project does not have and `--deploy` when a platform deploys by itself. Say what each command does
  before the panel. A command never carries a secret or a `$variable`: what needs one goes in a
  script of the project that reads the environment. Deciding this deploys nothing.
- **Mutation is optional, and only for high-risk slices.** `ppc next` brings it up when the first one is planned; `ppc ask mutation` turns it on or off
  at any time. Say what it is in a line: small faults are put in the code to see which ones no test notices. Give the licence the question
  names, as it is: some tools cost money for commercial work. After a yes, carry out `ppc mutation --setup` in a `chore:` commit of its own, and
  run `ppc mutation --check` until it works: "NOT PROVED" means that the tool may not be running the tests, so look at its settings, and never
  weaken a test for it. If `ppc` cannot work out how to run it (its own build, several languages in one command), write a script that reads
  `PP_MUTATION_FILES` and leaves the report where `PP_MUTATION_REPORT` says, and put it to them with `ppc ask mutation --command "<command>"`.
  With `close-ci`, `ppc init --apply --update` writes the workflow `pp-mutation.yml`: add to it what the machine of the CI does not bring.
- Only these eight standards. Anything else the person wants recorded about how they work (a commit message style, a review
  rule) goes in their own part of `CLAUDE.md`, outside the pp-suite block.

## Steps

1. Run `ppc standards`. Tell the person in a few lines what each undecided standard is, what is recommended and why.
2. **Every undecided standard at once (the usual case).** Run `ppc ask standards` and ask that question with the
   AskUserQuestion tool: the same options in the same order. You may put the words in the person's language; everything
   after the last ` — ` stays as printed. Before the panel, say in one line per option what happens if they pick it.
   - "Take the recommendations": run the command of that option right away.
   - "One by one": go to step 3 for each undecided standard.
   - Anything else: decide nothing.
3. **One standard.** Run `ppc show <standard>`, then `ppc ask <standard>` and ask it the same way. Run only the command of the
   option they picked.
   - If they choose **Other** and describe their own rule or tool (for example "Sentry for errors", "GitLab with merge
     requests reviewed by two people"), run `ppc ask <standard> --details "<their words, without double quotes>"` and ask
     that question. It records the standard as `custom`, in their words.
4. After any decision, run `ppc constitution`, so `CLAUDE.md` lists the adopted standards.
5. Run `ppc validate` and report what it says about the standards:
   - `S03` means security, observability or experience was adopted and the design has no quality attribute for it (`security`, `operability`, `usability`). Offer to open a
     change request (`ppc change-request --standard <id> --title ... --problem ... --proposal ...`) so the design carries it; it needs no slice,
     so do not plan one only to raise it. That change goes through the person like any other.
6. Say what follows from what they chose, in one line each. Do not do it now:
   - `ci` adopted on GitHub or GitLab: setting up the pipeline is work; `/pp-plan` gives it a slice.
   - `git` with a branch per slice: `/pp-build` works on a branch named `slice/<id>` from the next slice on. With `branch-per-slice-squash`,
     `refs/pp/<id>` has to be pushed with each branch, and a CI workflow written before has to fetch it (`ppc next` says so).
   - A standard decided "later": `ppc next` asks again when its trigger happens.
7. End with two lines: what was decided, and what `/pp` does next.
