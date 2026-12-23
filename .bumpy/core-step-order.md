---
"@mantaq/core": patch
---

An event that arrives while a handler runs (a region child's output, `inject`) now waits until that step's transition is reported, so `send` and `inject` give the same trace. An internal event with no handler always puts the actor in `__error`, also when other events wait behind it. Calling `recover()` inside `on("error")` no longer reports `done` or runs the `m.any()` handler of the failed event, and later events are handled. A handler that disposes its own actor ends the step there: the actor keeps its state instead of moving to the returned one, and `settled()` resolves.
