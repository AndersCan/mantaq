---
"@mantaq/traversal": patch
---

Trapped-state detection no longer treats a `region.*` onAny edge as reaching states of nested regions such as `region.sub.state`, so a stuck state there is reported as trapped.
