# Where the ideas come from

What pp-suite takes from each idea or source, and no more than that. The tools it is built on (Claude Code, The Architect, Spec
Kit, plain Node and git) are in the [README](../README.md#learn-more).

Quotes are from the pages linked; a page can change. A source is advice or a finding, not proof that pp-suite works: what was
measured here is in the reports: [experiment 1](experiment-report.md), [experiment 2](experiment-report-2.md),
[pressure tests](pressure-tests.md) and the [first real project](first-real-project-report.md).

| Idea | What pp-suite takes from it |
|---|---|
| **Spec-driven development** ([Spec Kit](https://github.com/github/spec-kit), [OpenSpec](https://github.com/Fission-AI/OpenSpec)) | Write it down before you build, so the agent works from a shared truth |
| **Agile and XP: vertical slices, the walking skeleton** (Alistair Cockburn), **tracer bullets** (*The Pragmatic Programmer*) | Something runs from the first slice, and every slice is a small, visible step you can review |
| **Test-driven development and [Kent Beck's augmented coding](https://www.kentbeck.com/summaries/augmented-coding-beyond-the-vibes/)** | Tests catch what an agent breaks. Beck reports agents deleting tests to get a green run, so in the strict cycle ours are locked |
| **[Technical debt](https://c2.com/doc/oopsla92.html)** (Ward Cunningham) | A shortcut is a loan: it is recorded, a person decides it, and a slice pays it |
| **[Architecture decision records](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions)** (Michael Nygard) | Decisions are short, dated and kept next to the design, so the *why* survives the project |
| **[Claude Code's best practices](https://code.claude.com/docs/en/best-practices)** | What must always happen belongs in a hook, not in a request |
| **[Ponytail](https://github.com/DietrichGebert/ponytail)** (Dietrich Gebert) | The least code that works, and a `shortcut: <limit>, <when to upgrade>` comment for each simplification left on purpose: pp-suite names it for the `lean-code` role and turns those comments into proposed debt at the close ([tools](tools.md#ponytail-the-known-tool-for-lean-code-2026-12-13)) |
| **TDD for skills** (`writing-skills` in [Superpowers](https://github.com/obra/superpowers), Jesse Vincent) | A skill's rule is tested by watching an agent break it without the skill and hold it with the skill, under pressure ([pressure tests](pressure-tests.md)) |
| **[Building agents: when to fold subagents into your main agent loop](https://claude.com/es/resources/articles/building-agents-when-to-fold-subagents-into-your-main-agent-loop)** (Anthropic, Oct 2026) | One agent loop; the order of steps in skills, hard constraints and approval gates in tools; evals first, run more than once. pp-suite is built that way ([how it works](how-it-works.md#one-loop-not-a-team-of-agents)); the guide's figures are anecdotes from the vendor, and we did not measure that one loop beats several agents |
| **[Professional Software Developers Don't Vibe, They Control](https://arxiv.org/abs/2512.14012)** (Huang, Reyna, Lerner, Xia, Hempel) | Experienced developers "retain their agency in software design and implementation" (field observations N=13, surveys N=99). The decisions that matter stay a person's, through the panel, and the agent cannot approve for you |
| **[TDD inside the agent loop - theater or actual value?](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html)** (Birgitta Böckeler, martinfowler.com) | In a small eval, "agents still sometimes skipped or faked the red step, or implemented ahead of the test so that it passed immediately", and TDD showed no clearly discernible quality difference at several times the tokens. The strict cycle is optional per slice, and its cost is stated, not hidden |
| **[Spec-Driven Development: The Waterfall Strikes Back](https://marmelab.com/blog/2025/11/12/spec-driven-development-waterfall-strikes-back)** (François Zaninotto, Marmelab) | "SDD reminds me of the Waterfall model", and "review time doubles" when the spec already contains code. The design is short and firm, not frozen; slices are thin; the agent writes the records and a person decides |
