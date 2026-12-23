# Changelog

## 0.6.0

<sub>2026-12-23</sub>

- _(minor)_
  The history starts with the initial state and its effects, for the actor and each region, also when the actor has left that state since. Before, coverage counted these effects as never run, `assertEffectRan` failed for them and `assertEffectNeverRan` passed. When an initial effect threw or rejected before `instrument` was called, the initial state's effects are left out.
- _(patch)_
  State names that hold a dot are read right: `trappedNodes` no longer reports such a state of a region that an `onAny` edge leaves, and `coveringWalks` walks such a state of the root machine. `buildGraph` marks the active state of a region inside a region, and keeps both edges when hyphenated event and state names join to the same edge id. The second of those two edges gets the suffix `~2`; no other node or edge id changes, so saved visualizer documents still match.
- _(patch)_
  `history.entries()` returns a copy, like the other readers. Entries kept from one run were emptied by the next `history.reset()`.

## 0.5.1

<sub>2026-12-19</sub>

- _(patch)_
  Trapped-state detection no longer treats a `region.*` onAny edge as reaching states of nested regions such as `region.sub.state`, so a stuck state there is reported as trapped.

## 0.5.0

<sub>2026-12-16</sub>

- _(minor)_ [user]: Added trappedNodes(graph) to list states that can never reach a final state.
- _(patch)_
  [user]: Fix reach checks reporting every state as unreachable when @mantaq/core is installed as a second copy. @mantaq/core must be installed alongside these packages.
- _(patch)_ `trappedNodes` no longer lists states that reach a final state through an `onAny` edge.

## 0.4.3

<sub>2026-12-11</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.11.0

## 0.4.2

<sub>2026-12-02</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.10.1

## 0.4.1

<sub>2026-12-02</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.10.0

## 0.4.0

<sub>2026-12-01</sub>

- _(minor)_
  `coveringWalks(graph)` plans event walks from the initial state that together take every sendable edge at least once, and lists the edges no walk can reach. Events the machine raises itself are followed as `sender: "machine"` steps. `sendableEdges(graph)` returns the edges an outside sender can take.

## 0.3.11

<sub>2026-11-17</sub>

- _(patch)_
  Breaking: an actor has a clock only when you give it one, and a timer without a clock does not compile.

  - `Actor({ … })` with no `clock` has no time: `actor.clock` is `undefined` and its effects' `input` has no `clock`. `input.clock.setTimeout(…)` in such an actor fails with `Property 'clock' does not exist`, and `withTimeout(…)` with `Property 'clock' is missing`. Before: `create: () => Actor({ …, setup: (m) => m.effect(s, { name: "wait", fn: (input) => withTimeout(3000, { input, event }) }) })` ran on a real clock. After: `create: ({ clock }) => Actor({ clock, … })`.
  - `RealClock` is no longer exported. Real time comes from `machine(id, { create })`, whose `create` gets a real clock unless a test or tool passes one. Before: `Actor({ clock: RealClock() })`. After: `machine("id", { create: ({ clock }) => Actor({ clock, … }) })`.
  - `AnyActor.clock` is optional, so an actor without a clock is accepted wherever any actor is.
  - sugar: `createPool` has no `clock` option. The pool's inbox and workers have no clock. Before: `createPool({ name, workers, run, clock })`. After: `createPool({ name, workers, run })`.
  - sugar: `withTimeout` called without a clock throws `withTimeout(<ms>): this actor has no clock. Pass the clock create() gets to Actor({ clock }).` and the machine goes to its error state. With types this cannot happen; it can with a cast or from JavaScript.
  - A `clock` typed `Clock | undefined` is read as a clock unless `exactOptionalPropertyTypes` is on. Pass a `Clock`.
  - sugar parts (`definePart`, `withParts`) are typed as if the actor has a clock. A part with a timer on an actor without one fails when the timer starts, not at compile time.

## 0.3.10

<sub>2026-11-17</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.8.0

## 0.3.9

<sub>2026-11-13</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.7.2

## 0.3.8

<sub>2026-11-08</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.7.1

## 0.3.7

<sub>2026-11-07</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.7.0

## 0.3.6

<sub>2026-11-07</sub>

- _(patch)_
  READMEs rewritten against the current API (`Actor({...})`, `m.on(state, { event, to, handler })`, `VirtualClock()`, `setTimeout(ms, { cb, signal })`, `on("change", { fn })`); every README `ts` snippet now typechecks in `docs:check`. Core README gains "See your machine" (`@mantaq/inspect` Vite plugin) and the agent-skill install line. Packages declare `homepage`, `repository`, `bugs` and `keywords`.

## 0.3.5

<sub>2026-11-06</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.6.0

## 0.3.4

<sub>2026-11-05</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.5.4

## 0.3.3

<sub>2026-11-03</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.5.3

## 0.3.2

<sub>2026-11-03</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.5.2

## 0.3.1

<sub>2026-11-02</sub>

- _(patch)_ Updated dependency `@mantaq/core` v0.5.1

## 0.3.0

<sub>2026-11-01</sub>

- _(minor)_
  **Breaking.** Builder handlers take `event` instead of `eventRef`, and declare
  their targets in `to`:

  ```ts
  m.on(idle, { event: GO, to: [busy, done], handler: () => ({ state: busy }) });
  ```

  The handler's return type is narrowed to `to[number]`: returning an unlisted
  state fails to compile, and omitting `to` means the handler can only stay. The
  builder records `to` in `BuiltMaps.targets` (on `actor.options.targets`), so the
  full transition graph is static data. `buildGraph` now draws one edge per
  declared target and a `stay` edge for handlers without `to`. `onAny` edges
  leave a single `*` source (`ANY_NODE_NAME`, `isAnyNode`) instead of being
  copied onto every state. Probing only labels edges with contexts and emits.

  Migrate with `node packages/codemod/src/cli.ts <tsconfig.json>...`, then `vp check`.

## 0.2.0

<sub>2026-09-04</sub>

- _(minor)_
  Export INITIAL_NODE_ID from @mantaq/traversal; buildGraph returns empty graph instead of throwing; drop Date.now timestamps from history; remove dead assertReachedState/assertNeverReachedState aliases from @mantaq/test.
- _(minor)_
  Named effects: `m.effect(stateRef, { name, fn })` — the name is required and identifies
  the effect in tests and history. Effects are now recorded when they actually run:
  `TransitionInfo` carries `effects: string[]`, and `@mantaq/traversal` history effect
  records are `{ stateName, effectName }` instead of being inferred from registration.
  Test harness assertions take both names: `assertEffectRan(stateName, effectName)`,
  `assertEffectNeverRan(stateName, effectName)`, `wasEffectRun(stateName, effectName)`.
  Breaking: all `m.effect(stateRef, fn)` call sites must pass `{ name, fn }`.
- _(patch)_ Harness observes region child states and transitions (#199).
- _(patch)_ buildGraph keeps the initial-state edge for object-form initial (#201).
- _(patch)_ findCycles finds cycles reachable through already-visited nodes (#209).
- _(patch)_ findCycles reports each cycle once (#232).
- _(patch)_ Cleaned AI writing tells from docs and code comments; removed prose em dashes repo-wide.

## 0.1.2

<sub>2026-08-20</sub>

- _(patch)_
  InstrumentedActor mirrors the new on("error") overload on AnyActor so instrumented actors stay assignable to their originals.
- _(patch)_
  Deleted the internal registry and its `@mantaq/core/internal` entry point. Output fan-out is now a public `on("output")` subscriber hook; actors gained public `inject(event)` and terminal `dispose()`.

## 0.1.1

<sub>2026-08-13</sub>

- _(patch)_
  Added actor recovery, transition observability, snapshot state payloads, and hardened clocks against invalid ms; fixed error-report accuracy and made the test harness context-generic. Banned console.* in library src — failures now throw (misconfiguration) or route to the error state (runtime), with platform-matching clock delay clamping.

## 0.1.0

<sub>2026-08-12</sub>

- _(minor)_
  Breaking: events are now envelopes { type, payload } instead of flat { id, ...payload }. EventRef.id renamed to .type. Payload id can no longer be clobbered by the event type. All payload reads move to event.payload.*
- _(patch)_ sync dependents to core 0.0.3
- _(patch)_ Fixed exports in committed package.json pointing at missing dist; vp pack rewrites them at publish time
- _(patch)_
  Added universal terminal error state for contained user errors; send() no longer throws and errors surface via snapshot().error.

## 0.0.2

<sub>2026-08-09</sub>

- _(patch)_
  Context in handlers and effects is now a handle (`context.get()` / `context.set()`), and `set()` replaces the whole context — so context writes emit a `change` event even without a transition. Snapshots now carry `context`, and change handlers receive the previous snapshot (`(snapshot, prev)`) for identity comparison.

## 0.0.1

<sub>2026-08-09</sub>

- _(patch)_
  First 0.0.1 release: actor-model state machine runtime (hierarchical states, events, effects, virtual clock) with sugar helpers, graph traversal/coverage, test harness, seeded property-based testing, and the shared Either utility — all north-star quality gates enforced.
