---
"@mantaq/traversal": minor
"@mantaq/test": minor
---

The history starts with the initial state and its effects, for the actor and each region, also when the actor has left that state since. Before, coverage counted these effects as never run, `assertEffectRan` failed for them and `assertEffectNeverRan` passed. When an initial effect threw or rejected before `instrument` was called, the initial state's effects are left out.
