# @mantaq/codemod

Source migrations for breaking Mantaq API changes. Each transform reads the
TypeScript type checker, not text patterns, and is idempotent.

```sh
node packages/codemod/src/cli.ts packages/*/tsconfig.json [--dry-run]
vp fmt && vp check
```

Node 22.18 or later runs `cli.ts` as is. A config with an error `tsc` would
report, a config with no source files, or an unknown flag prints the reason to stderr and exits 1
before any file is written.

`vp check` is the oracle. Anything the codemod cannot resolve is left as a
compile error on purpose, never guessed.

## Transforms

Run in order (`TRANSFORMS` in `src/migrate.ts`). The program is rebuilt between
steps, so later transforms see earlier rewrites.

| name              | change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `event-key`       | `m.on(s, { eventRef: E })` → `m.on(s, { event: E })`. Only on calls whose receiver is an `ActorBuilder` (aliases included).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `declare-targets` | Adds `to: [...]` from the handler's inferred return type. Expressions come from the enclosing `Actor({ states })` array, else from the handler's own `state:` values bound outside it. A non-literal or unreachable target becomes `to: [/* codemod: unresolved ... */]`, which fails `vp check` at that call.                                                                                                                                                                                                                                                                                                                                                               |
| `chain-api`       | `m.on(s, { event: E, … })` → `m.state(s).on(E, { … })`; `m.onAny({ event: E })` → `m.any().on(E, …)`; `m.effect(s, def)` → `m.state(s).effect(def)`. Adjacent calls on one receiver become one statement per state, in first-appearance order, so registration order per state is kept. Order across states is not: a call for a later state moves up to the first call of its state, so `m.on(a, E1); m.on(b, E2); m.on(a, E3)` becomes `m.state(a).on(E1).on(E3); m.state(b).on(E2)`. Reviewers should check per-state order, not the whole file's order. Only calls whose receiver is an `ActorBuilder` (aliases included). Calls it cannot rewrite are left as they are. |

## Adding a migration

1. Write `src/transforms/<name>.ts` exporting a `Transform` (`edits(file, checker) => Edit[]`). Return no edits for already-migrated code.
2. Append it to `TRANSFORMS`.
3. Cover it in `src/migrate.test.ts` (and `*.error.test.ts` for unresolved cases) with the `machine()` fixture.
4. Make the breaking API change, run the CLI over the repo, then `vp check` and `vp test`.
