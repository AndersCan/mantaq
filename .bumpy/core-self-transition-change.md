---
"@mantaq/core": patch
---

A self-transition that carries a new payload now emits a `change` notification, so `change` subscribers and `watch` see the updated payload.
