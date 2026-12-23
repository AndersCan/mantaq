---
"@mantaq/core": minor
---

`Actor` throws for a state named `Any` or `__error`. The handlers of a state named `Any` ran in every other state, and twice in their own; a state named `__error` looked like a dead actor.
