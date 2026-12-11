---
"@mantaq/test": patch
---

`assertAllStatesVisited` and `assertAllTransitionsVisited` skip the any-state node and count an `onAny` transition as covered once its event fired from a state in its scope, matching `coverage()`. Before, they could never pass for a machine using `m.any()`.
