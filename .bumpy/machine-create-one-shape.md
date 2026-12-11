---
"@mantaq/core": minor
"@mantaq/inspect": minor
---

Breaking: a machine's `create` always returns `{ actor, ...extras }`; a bare actor is a type error. `machine("x", { create: ({ clock }) => Actor({ ... }) })` becomes `create: ({ clock }) => ({ actor: Actor({ ... }) })`, and `const actor = x.create()` becomes `const { actor } = x.create()`. Inspect reads every factory result as `{ actor, ... }`.
