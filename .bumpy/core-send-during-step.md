---
"@mantaq/core": minor
---

`send()` called while a handler of the same actor runs now waits until that step's transition is reported, as `inject()` does. Before, the event was handled in the middle of the step: in the old state, with its move undone by the handler's own. An endless loop of such sends now ends with the reason `budget` instead of a stack overflow.
