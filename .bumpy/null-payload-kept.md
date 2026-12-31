---
"@mantaq/core": patch
---

[user]: An event sent with a `null` payload reaches handlers, effects and `on("transition")` as `null`, on the object that was sent. It used to arrive as `{}`, on a copy that `is()` refused. A handler that reads a field of a `null` payload now throws; check for `null` sends.
