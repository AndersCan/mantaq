---
"@mantaq/watch": minor
---

`watch({ viz, machines, share })` watches running machines and gives each connection `VizWatchMessage`s: the document first (without its runs and fuzz results), where each machine is, then one step for each synchronous turn of a machine. `share` decides which context, payload and error text leaves the process; by default none does, and event payloads never do. `vizJson` turns any value into JSON for `share`, and `sseText` writes a message as a server-sent event.
