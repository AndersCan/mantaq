---
"@mantaq/core": minor
"@mantaq/sugar": minor
"@mantaq/inspect": minor
"@mantaq/viz": patch
---

Breaking: the machine builder has one form, grouped by state. `m.on(state, { event, to, handler })` is `m.state(state).on(event, { to, handler })`; `m.onAny({ event, … })` is `m.any().on(event, …)`; `m.effect(state, def)` is `m.state(state).effect(def)`. Each state's links sit on one chain, and each link keeps its own JSDoc above it. The old forms are removed, with no alias. Migrate a repo with `node <mantaq checkout>/packages/codemod/src/cli.ts <tsconfig>… --dry-run`, then without `--dry-run`, then format and typecheck.

Breaking for sugar parts: `definePart`, `use` and `withParts` receive the new builder.

Breaking for inspect: it reads only the chain form, so upgrade core, sugar and inspect together.
