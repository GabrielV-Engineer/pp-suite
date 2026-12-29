# How the slices are cut and ordered

- One or more `feature` slices per capability, ordered by its priority (must, then should, then could).
- **A risk may go first, openly.** To prove something before going end to end (an engine nobody has measured, a library
  nobody has tried), plan a `spike` (`timebox_hours`, `disposable: true`) and say which question it answers. A spike
  learns; it does not deliver the capability, so the capability still needs its own feature slice.
- Acceptance criteria come from the capability's description and the quality attributes. Write them as "Given ..., when
  ..., then ...".
