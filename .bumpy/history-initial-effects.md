---
"@mantaq/traversal": minor
"@mantaq/test": minor
---

The history holds the effects that the initial state (and each region's) ran on construction. Before, coverage counted them as never run, `assertEffectRan` failed for them and `assertEffectNeverRan` passed.
