# What a review looks for

## The design and the slices, for meaning (`/pp-check analyze`), in this order

- **Contradiction.** A slice, an acceptance criterion or a decision that implements a **non-goal**, contradicts a decision in
  force, or names something the design removed (for example a quality target about a feature that was cut). Text in one
  file that says the opposite of another.
- **Vague criteria.** An acceptance criterion or quality target with no value to check ("fast", "user-friendly", "valid",
  "properly"), or one that two readers would test differently.
- **Coverage in meaning.** A capability whose description has a part no criterion verifies, or a criterion that checks
  something no capability asks for.
- **Out of scope that does not hold.** A line that sends something to another slice ("later, in SL-003") when that slice
  does not do it, or a slice that does what another says it leaves out.
- **Drift in names.** The same thing under two names across the design and the slices.
- **Size risk.** A slice whose behavior, criteria and components suggest it will not fit the production-code budget.
- **Fix slice without a reproduction.** A slice of type `fix` with no `## Reproduction` section, no severity, or steps that do
  not match its `## Behavior`; a first criterion that no test could fail on. Say `not reproduced yet` is acceptable and
  report it as such, not as missing.
- **Kept additions.** An addition a person kept that now conflicts with a target or a non-goal.
