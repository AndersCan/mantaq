---
"@mantaq/test": patch
---

An `onAny` edge declared without `to` is covered by its event firing from a state in its scope, so `assertAllTransitionsVisited` and `coverage()` no longer report it as unvisited.
