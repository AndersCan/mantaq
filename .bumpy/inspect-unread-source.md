---
"@mantaq/inspect": minor
---

`expectNoDesignErrors` fails when `source` cannot be read and names the path and the folder a relative path is read from; before, it passed without checking names. `source.file` may be relative to the folder the tests run in. `inspect()` returns `unreadSource`.
