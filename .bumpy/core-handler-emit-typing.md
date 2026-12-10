---
"@mantaq/core": minor
---

Breaking (types only): a handler's `emit` entries are typed as created events, like an effect's `emit`, so an internal event or output with a required payload no longer compiles without it (`emit: [{ type: "CHOSEN" }]` for `event("CHOSEN")<{ x: number }>()`). Use `chosen.create({ x: 1 })`. `TransitionResult` gains an optional third parameter, the emitted event type.
