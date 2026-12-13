---
"@mantaq/watch": minor
"@mantaq/inspect": patch
---

New package `@mantaq/watch`. `observe(made, hooks)` reports what a running machine does: each transition and error of its actor, regions, other actors and actor map children, the root's outputs, and children joining and leaving. `where()` gives where it is now. The live driver in `@mantaq/inspect` is built on it, and hears map children through the map's `spawn` and `remove` events where sugar has them.
