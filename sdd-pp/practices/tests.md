# How the tests are written

## Light cycle (`/pp-build`)

For each acceptance criterion, in small steps: write a test that expresses it, watch it fail for the right reason, write the least
code that passes it, run all the tests.

## Strict cycle (`/pp-red`)

Write at least one test per acceptance criterion, named after it (`AC-1`, `AC-2`, ...). Test behavior
through the public interface (an HTTP endpoint, an exported function), never internals.
