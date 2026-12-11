---
"@mantaq/core": patch
---

`send()` ignores an event declared only in `internal`, as its type already said; `inject()` still delivers one.
