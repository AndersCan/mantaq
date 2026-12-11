---
"@mantaq/core": patch
---

`send()` of an event declared only in `internal` puts the actor in its error state (`unhandled`), as an internal event with no handler does; `inject()` still delivers one.
