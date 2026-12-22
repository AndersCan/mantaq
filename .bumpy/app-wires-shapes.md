---
"@mantaq/inspect": patch
---

The machines overview reads more of the app code: a machine used through `export { door as frontDoor }` is no longer listed as not run, listeners written as `fn(event) { ... }` or `{ fn }` give their arrows, `event.type === "a" || event.type === "b"` gives one arrow per output, and a negated check no longer names the output it rules out.
