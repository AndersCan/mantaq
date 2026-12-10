---
"@mantaq/core": minor
---

Breaking: an internal event an effect emits synchronously while its state is entered now waits until the step that entered the state is reported, as the docs say. Transition order is the step first, then the handler's emitted events, then the effect's. An effect that emits and then throws in that step fails on its own throw; the emitted event is not handled.
