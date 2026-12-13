---
"@mantaq/test": patch
---

An `onAny` edge fired from a top-level state whose name contains a dot is now counted as covered by `assertAllTransitionsVisited` and `coverage()`, instead of being reported as unvisited.
