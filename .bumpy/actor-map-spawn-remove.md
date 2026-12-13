---
"@mantaq/sugar": minor
---

Actor maps report children joining and leaving: `map.on("spawn" | "remove", { fn: (key) => … })`. `ActorMap` has the new `on` member, so a hand-written `ActorMap` must add it. `createActorMap` takes a named `ActorMapOptions`.
