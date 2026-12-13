---
"@mantaq/test": patch
---

An `onAny` edge declared without `to` is no longer reported as visited when its event only fired inside a region, so `assertAllTransitionsVisited` and `coverage()` report the root edge as unvisited.
