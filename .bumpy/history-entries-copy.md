---
"@mantaq/traversal": patch
---

`history.entries()` returns a copy, like the other readers. Entries kept from one run were emptied by the next `history.reset()`.
