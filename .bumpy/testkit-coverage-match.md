---
"@mantaq/test": patch
---

Coverage and the transition assertions no longer mix up transitions whose state and event names hold a colon (`a` + `b:c`, `a:b` + `c`). A `m.any()` transition counts as visited only when the state's own handler does not declare the same move, and is now also found for a region state with a dot in its name. A test that relied on one of these false matches can now report an uncovered transition.
