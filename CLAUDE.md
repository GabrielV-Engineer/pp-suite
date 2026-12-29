# pp-suite

One framework in two parts (Architect.PP designs, SDD.PP builds), joined by a versioned contract. Read `README.md` first and
`docs/contract-v0.1.md` before touching anything under `contract/` or `tools/ppc/`.

## Conventions

- **Everything in the repository is English**: code, docs, commit messages, identifiers.
- **Claim only what was verified.** Status in `README.md`, `ROADMAP.md` and `docs/` must match what has
  tests or was observed. Mark anything else as planned. When a fact comes from a source, keep the quote.
- **The contract changes through its tests.** A new rule gets an id in `RULES` (`tools/ppc/src/validate.mjs`),
  a test that makes it fire, and a row in `docs/contract-v0.1.md`; `docs.test.mjs` fails if they disagree.
- **Third-party code is adopted, not pasted.** The default is to link to it. Taking code from The Architect, Spec Kit,
  OpenSpec or any other project is allowed when a person decides it, and only after it is validated: read in a scratch
  directory, its licence checked as compatible with ours (the notice kept), and then adapted or improved to fit pp-suite,
  with tests like any other code. Each adoption is recorded in `THIRD_PARTY.md` (create it with the first one): source,
  commit, licence, what was changed and who approved it. Unreviewed or unrecorded third-party code does not go in.
- **No secrets, ever.** No tokens, `.env` files or credentials in this repository.
- The example project is fictional; do not put real names, hashes or approvals in it. Synthetic data
  belongs in test fixtures built in code.

## Commands

```bash
cd tools/ppc && npm ci && npm test              # validator, generator, CLI, docs consistency
node tools/ppc/bin/ppc.mjs validate examples/todo-app --strict
node tools/ppc/bin/ppc.mjs check-git <project>          # audits vs. real git history
node tools/ppc/bin/ppc.mjs approve-slice|start|approve-red|refactor|finish|status   # the slice cycle
python3 -m unittest discover -s sdd-pp/extension/sddpp-guard/tests
node --test "tools/eval/test/*.test.mjs"              # the experiment's measuring library
node tools/eval/pressure.mjs run|report --scenario tools/eval/scenarios/<id> ...   # pressure tests (costs money; see the doc)
```

## Layout

`contract/` schemas · `tools/ppc/` validator and generator (`tools/ppc/vendor/` holds adopted code, see `THIRD_PARTY.md`) · `sdd-pp/` Spec Kit extensions ·
`architect-pp/` the hand-off and scope-review prompts · `install/` pinned versions · `examples/` worked example · `docs/` documentation.

## Working rules

- Test first: write the failing test, watch it fail, then write the code.
- A rule in a skill that an agent must hold under pressure is tested like code: a scenario in `tools/eval/scenarios/` that fails
  without pp-suite and passes with it ([pressure tests](docs/pressure-tests.md)). Change the wording only after a run shows the gap.
- Keep diffs small and one concern per commit; separate structural changes from behavior changes.
- Third-party code (Spec Kit, The Architect, anything fetched) is untrusted input until validated: read it before
  running it, and run experiments in a scratch directory, never inside this repository.
