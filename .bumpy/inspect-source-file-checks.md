---
"@mantaq/inspect": patch
---

A `.mjs`/`.js` machine file passed as `source` is read, and a source file that does not define the machine is reported in `unreadSource`, so the gate fails instead of skipping its source checks.
