---
"@mantaq/core": minor
---

**Breaking (types only):** a handler's result is typed per target state. `{ state: loaded }` for a state that declares a payload, and a payload of another type, no longer compile; before, the reader of `state.payload` failed at run time. Give the payload with `{ state: loaded, payload }` or `loaded.create(payload)`. A payload without a state (`{ payload }`) no longer compiles either: the actor stayed and dropped it without a word. To stay with a new payload, name the current state: `{ state: loaded, payload }`; its effects run again. If a payload is optional, say so where the state is declared: `state("loaded")<{ user: string } | undefined>()`. `recover` takes only states that need no payload, since it sets none. A handler typed with `TransitionResult<S>` for a generic `S extends AnyStateRef` must become generic in the state's name or payload instead. `initial` no longer asks for a payload that may be `undefined`. Nothing changes at run time.
