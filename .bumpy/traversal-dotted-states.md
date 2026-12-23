---
"@mantaq/traversal": patch
---

State names that hold a dot are read right: `trappedNodes` no longer reports such a state of a region that an `onAny` edge leaves, and `coveringWalks` walks such a state of the root machine. `buildGraph` marks the active state of a region inside a region, and keeps both edges when hyphenated event and state names join to the same edge id. The second of those two edges gets the suffix `~2`; no other node or edge id changes, so saved visualizer documents still match.
