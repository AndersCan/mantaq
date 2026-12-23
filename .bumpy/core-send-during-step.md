---
"@mantaq/core": minor
---

`send()` to an actor during its own step waits until that step's transition is reported, as `inject()` does. A step is a handler, an effect while its state is entered, and an `on("transition")` subscriber. There `send()` now returns before the event is handled, so the state read on the next line is still the current step's; before, it was already the new one. Outside a step, `send()` handles the event at once, as before.

This repairs events handled in the middle of a step: two actors that sent to each other during a step could end in the wrong state, because the running handler's own move replaced the one the event had made. An endless loop of such sends now ends with the reason `budget` instead of a stack overflow.
