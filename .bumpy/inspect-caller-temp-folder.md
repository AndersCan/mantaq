---
"@mantaq/inspect": patch
---

`openViz` no longer deletes the folder a `makeTempDir` option returns; it removes only the temporary folder it made itself, on close and on failure.
