---
"@mantaq/core": minor
---

Events that an effect of the initial state emits while the actor is constructed are handled after all effects of that state ran, as on every other entry. Before, the first one was handled in the middle of its effect: when it moved the actor, the rest of that effect's events were lost and the state's later effects never ran. An event that was lost this way now reaches the new state: when that state has no handler for it, the actor ends in `__error` with the reason `unhandled`.
