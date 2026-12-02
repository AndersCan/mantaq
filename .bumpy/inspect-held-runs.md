---
"@mantaq/inspect": patch
---

A recorded walk's page copy keeps the events only a running timer or effect sends, so a recorded timeout plays on the live page as in its test. Someone who feeds `VizMachine.runs` steps to their own `createDriver(..., { effectMode: "real" })` may now see a timer's event in the list.
