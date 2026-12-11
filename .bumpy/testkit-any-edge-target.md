---
"@mantaq/test": patch
---

An `onAny` edge counts as covered only by a transition that went to its target, so a state's own handler for the same event no longer covers it.
