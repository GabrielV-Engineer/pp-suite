# How the code is written

- **Reuse before you write.** Before you write a function, read "Existing files" on the card (`ppc show <id>`; `ppc show <id> --files`
  lists them all) and search the code for one that already does the job. Use it the way the code around it does; a second
  copy of a helper is debt the day it is written.
- No abstraction for a case that does not exist yet.
- Nothing hardcoded that varies per environment: it comes from configuration.
