---
"@mantaq/inspect": minor
---

`recordRuns` fails a test whose walk its board page plays to another state than the test ended in, and does not record the run. The page never runs an effect body, so a walk that reads what an effect body wrote (a variable an effect fills) ended elsewhere there while the test passed. The message names both states. Breaking: such a walk now fails its test until the state it reads lives in context or a state payload, written by a handler.
