# Changelog

## 0.13.0

<sub>2026-12-23</sub>

- _(minor)_
  Events that an effect of the initial state emits while the actor is constructed are handled after all effects of that state ran, as on every other entry. Before, the first one was handled in the middle of its effect: when it moved the actor, the rest of that effect's events were lost and the state's later effects never ran. An event that was lost this way now reaches the new state: when that state has no handler for it, the actor ends in `__error` with the reason `unhandled`.
- _(minor)_
  `send()` to an actor during its own step waits until that step's transition is reported, as `inject()` does. A step is a handler, an effect while its state is entered, and an `on("transition")` subscriber. There `send()` now returns before the event is handled, so the state read on the next line is still the current step's; before, it was already the new one. Outside a step, `send()` handles the event at once, as before.

  This repairs events handled in the middle of a step: two actors that sent to each other during a step could end in the wrong state, because the running handler's own move replaced the one the event had made. An endless loop of such sends now ends with the reason `budget` instead of a stack overflow.

- _(minor)_
  `Actor` throws for a state named `Any` or `__error`. The handlers of a state named `Any` ran in every other state, and twice in their own; a state named `__error` looked like a dead actor.
- _(minor)_
  **Breaking (types only):** a handler's result is typed per target state. `{ state: loaded }` for a state that declares a payload, and a payload of another type, no longer compile; before, the reader of `state.payload` failed at run time. Give the payload with `{ state: loaded, payload }` or `loaded.create(payload)`. A payload without a state (`{ payload }`) no longer compiles either: the actor stayed and dropped it without a word. To stay with a new payload, name the current state: `{ state: loaded, payload }`; its effects run again. If a payload is optional, say so where the state is declared: `state("loaded")<{ user: string } | undefined>()`. `recover` takes only states that need no payload, since it sets none. A handler typed with `TransitionResult<S>` for a generic `S extends AnyStateRef` must become generic in the state's name or payload instead. `initial` no longer asks for a payload that may be `undefined`. Nothing changes at run time.
- _(patch)_
  An event that arrives while a handler runs (a region child's output, `inject`) now waits until that step's transition is reported, so `send` and `inject` give the same trace. An internal event with no handler always puts the actor in `__error`, also when other events wait behind it. Calling `recover()` inside `on("error")` no longer reports `done` or runs the `m.any()` handler of the failed event, and later events are handled. A handler that disposes its own actor ends the step there: the actor keeps its state instead of moving to the returned one, and `settled()` resolves.
- _(patch)_
  Events passed to handlers, effects and transition hooks now pass `is()` when they carry a payload. When a change subscriber sends an event, the subscribers after it now get only the newest snapshot: before, they got the newest first and then the older one. A function subscribed twice stays subscribed when one of the two subscriptions ends. State or event names such as `constructor` or `toString` no longer collide with built-in object properties.
- _(patch)_
  On the real clock, a timeout or interval longer than 24.8 days now waits its full time; it fired at once, because platform timers cannot hold a longer delay. `VirtualClock.advance()` called inside a timer callback no longer moves time backwards. A `VirtualClock` no longer keeps disposed actors in memory.

## 0.12.0

<sub>2026-12-16</sub>

- _(minor)_
  Breaking: a machine's `create` always returns `{ actor, ...extras }`; a bare actor is a type error. `machine("x", { create: ({ clock }) => Actor({ ... }) })` becomes `create: ({ clock }) => ({ actor: Actor({ ... }) })`, and `const actor = x.create()` becomes `const { actor } = x.create()`. Inspect reads every factory result as `{ actor, ... }`.
- _(patch)_
  `send()` of an event declared only in `internal` puts the actor in its error state (`unhandled`), as an internal event with no handler does; `inject()` still delivers one.
- _(patch)_
  An `m.any()` handler's emitted events are now handled before the events of the effect of the state it enters, matching a state handler.
- _(patch)_ API reference: the machine example and TransitionResult type now match the shipped create and emit shapes.
- _(patch)_
  A self-transition that carries a new payload now emits a `change` notification, so `change` subscribers and `watch` see the updated payload.

## 0.11.0

<sub>2026-12-11</sub>

- _(minor)_
  Breaking (types only): a handler's `emit` entries are typed as created events, like an effect's `emit`, so an internal event or output with a required payload no longer compiles without it (`emit: [{ type: "CHOSEN" }]` for `event("CHOSEN")<{ x: number }>()`). Use `chosen.create({ x: 1 })`. `TransitionResult` gains an optional third parameter, the emit entry type: a created event, whose payload is required when the event has one (`{ type, payload? }` is only the default when the parameter is omitted), not the emitted event type.
- _(minor)_
  Breaking: an internal event an effect emits synchronously while its state is entered now waits until the step that entered the state is reported, as the docs say. Transition order is the step first, then the handler's emitted events, then the effect's. An effect that emits and then throws in that step fails on its own throw; the emitted event is not handled.

## 0.10.1

<sub>2026-12-02</sub>

- _(patch)_
  A transition handler may emit its machine's internal events, not only its outputs. The internal event is handled after the step, in the same send, so `change` fires once with the end state.

## 0.10.0

<sub>2026-12-02</sub>

- _(minor)_
  Breaking: the machine builder has one form, grouped by state. `m.on(state, { event, to, handler })` is `m.state(state).on(event, { to, handler })`; `m.onAny({ event, … })` is `m.any().on(event, …)`; `m.effect(state, def)` is `m.state(state).effect(def)`. Each state's links sit on one chain, and each link keeps its own JSDoc above it. The old forms are removed, with no alias. Migrate a repo with `node <mantaq checkout>/packages/codemod/src/cli.ts <tsconfig>… --dry-run`, then without `--dry-run`, then format and typecheck.

  Breaking for sugar parts: `definePart`, `use` and `withParts` receive the new builder.

  Breaking for inspect: it reads only the chain form, so upgrade core, sugar and inspect together.

## 0.9.0

<sub>2026-11-17</sub>

- _(minor)_
  Breaking: an actor has a clock only when you give it one, and a timer without a clock does not compile.

  - `Actor({ … })` with no `clock` has no time: `actor.clock` is `undefined` and its effects' `input` has no `clock`. `input.clock.setTimeout(…)` in such an actor fails with `Property 'clock' does not exist`, and `withTimeout(…)` with `Property 'clock' is missing`. Before: `create: () => Actor({ …, setup: (m) => m.effect(s, { name: "wait", fn: (input) => withTimeout(3000, { input, event }) }) })` ran on a real clock. After: `create: ({ clock }) => Actor({ clock, … })`.
  - `RealClock` is no longer exported. Real time comes from `machine(id, { create })`, whose `create` gets a real clock unless a test or tool passes one. Before: `Actor({ clock: RealClock() })`. After: `machine("id", { create: ({ clock }) => Actor({ clock, … }) })`.
  - `AnyActor.clock` is optional, so an actor without a clock is accepted wherever any actor is.
  - sugar: `createPool` has no `clock` option. The pool's inbox and workers have no clock. Before: `createPool({ name, workers, run, clock })`. After: `createPool({ name, workers, run })`.
  - sugar: `withTimeout` called without a clock throws `withTimeout(<ms>): this actor has no clock. Pass the clock create() gets to Actor({ clock }).` and the machine goes to its error state. With types this cannot happen; it can with a cast or from JavaScript.
  - A `clock` typed `Clock | undefined` is read as a clock unless `exactOptionalPropertyTypes` is on. Pass a `Clock`.
  - sugar parts (`definePart`, `withParts`) are typed as if the actor has a clock. A part with a timer on an actor without one fails when the timer starts, not at compile time.

- _(patch)_ READMEs use `machine(id, { create })`, and say an actor without a clock has no time.

## 0.8.0

<sub>2026-11-17</sub>

- _(minor)_
  Add `machine(id, { create })`: a machine is one typed value; `create` receives a `clock` (real time unless given) and builds a fresh actor.

## 0.7.2

<sub>2026-11-13</sub>

- _(patch)_
  A transition handler that returns nothing stays in the current state, the same as returning `{}`. It used to fail to compile and, at runtime, sent the actor to its error state. Breaking: none.

## 0.7.1

<sub>2026-11-08</sub>

- _(patch)_
  `settled()` no longer waits for an effect whose state the actor has left. That effect is aborted on exit and can no longer emit, so a test that injects an effect's answer can await `settled()` even when the real call never answers. Code that awaited `settled()` to see outside work an abandoned effect does after its state was left now resolves before that work.

## 0.7.0

<sub>2026-11-07</sub>

- _(minor)_
  Breaking: `RealClock().now()` now returns milliseconds since the Unix epoch (`Date.now()`), not milliseconds since the clock was constructed. `VirtualClock` is unchanged and still starts at 0.

## 0.6.1

<sub>2026-11-07</sub>

- _(patch)_
  READMEs rewritten against the current API (`Actor({...})`, `m.on(state, { event, to, handler })`, `VirtualClock()`, `setTimeout(ms, { cb, signal })`, `on("change", { fn })`); every README `ts` snippet now typechecks in `docs:check`. Core README gains "See your machine" (`@mantaq/inspect` Vite plugin) and the agent-skill install line. Packages declare `homepage`, `repository`, `bugs` and `keywords`.

## 0.6.0

<sub>2026-11-06</sub>

- _(minor)_
  Snapshots hand out the live context instead of a deep copy (reverses #226). Unchanged parts keep identity; `Snapshot.context` is typed `Readonly<C>`.

## 0.5.4

<sub>2026-11-05</sub>

- _(patch)_
  Transition handlers receive the typed current state as `state: { name, payload }`, so a handler can carry the payload into the next state without a guard.

## 0.5.3

<sub>2026-11-03</sub>

- _(patch)_ Run in runtimes without a global `AbortController` (such as Bare): effects fall back to an internal controller.

## 0.5.2

<sub>2026-11-03</sub>

- _(patch)_
  Docs: reading state in a UI with `actor.state.name`, and how a dead machine (`__error`) differs from a failed state the machine models.

## 0.5.1

<sub>2026-11-02</sub>

- _(patch)_ Docs declare the actor context as a typed const instead of casting it with `as`. A cast hides missing fields.

## 0.5.0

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

- _(patch)_
  `EventRef` brand is now a non-enumerable own property stamped by `create()`, and
  `is()` checks it with `Object.hasOwn`. The per-envelope `WeakMap` registry is
  gone. `toEqual`, JSON, and spread behavior are unchanged (#262, #264).

## 0.4.0

<sub>2026-09-04</sub>

- _(minor)_
  Named effects: `m.effect(stateRef, { name, fn })` — the name is required and identifies
  the effect in tests and history. Effects are now recorded when they actually run:
  `TransitionInfo` carries `effects: string[]`, and `@mantaq/traversal` history effect
  records are `{ stateName, effectName }` instead of being inferred from registration.
  Test harness assertions take both names: `assertEffectRan(stateName, effectName)`,
  `assertEffectNeverRan(stateName, effectName)`, `wasEffectRun(stateName, effectName)`.
  Breaking: all `m.effect(stateRef, fn)` call sites must pass `{ name, fn }`.
- _(patch)_
  Export INITIAL_NODE_ID from @mantaq/traversal; buildGraph returns empty graph instead of throwing; drop Date.now timestamps from history; remove dead assertReachedState/assertNeverReachedState aliases from @mantaq/test.
- _(patch)_ Actor.dispose cascades to region child actors (#207).
- _(patch)_ recover () aborts in-flight effect AbortController and resolves old queue settled () resolvers (#206 #203).
- _(patch)_ RealClock.setInterval honors already-aborted signal (#211).
- _(patch)_ Throw on duplicate on () /onAny () registration (#200).
- _(patch)_ VirtualClock.advance() terminates when a timer callback re-arms a same-deadline timer (#197).
- _(patch)_ Actor.#pendingEffects is pruned as async effects settle and cleared on dispose() (#198).
- _(patch)_
  Fix core clock and effect issues: RealClock.setInterval honors an already-aborted signal (#211); VirtualClock.setDrain supports multiple drains (#230); RealClock.clearTimeout/clearInterval detach their abort listener (#235); settled() awaits effects spawned by other effects (#237); VirtualClock.advance fires every distinct deadline (#238); non-native thenables are treated as async effects (#239).
- _(patch)_
  Snapshot hands subscribers a defensive copy of the actor context instead of the live reference (#226). `Snapshot.context` and `Snapshot.error.context` are deep-cloned; unchanged snapshots keep a stable context identity so `prev.context === snap.context` still signals "no context change".
- _(patch)_
  Revert #258: restore `EventRef.is()` to its pre-#258 contract that narrows to the
  full `CreatedOfEvent<T, Payload>` (payload stays in scope), instead of the
  type-tag-only guard. The tag-only guard over-promised soundness while breaking
  callers that read `e.payload` (red-CI-class friction across consumers). A sound
  symbol-brand replacement is tracked in #262.
- _(patch)_
  Make `EventRef.is()` a sound type guard via a per-type symbol brand (#262).
  `create()` stamps a non-enumerable brand onto the envelope; `is()` verifies it,
  so only `create()`-produced events satisfy the guard and payload narrowing is
  preserved without a runtime payload walk or `@ts-*` escapes.
- _(patch)_
  Mark `StateRef.regions()` as `@internal` and drop it from the public API docs
  (#241). It stores region config on `_regions` but the runtime never reads it, so
  calling it is a silent no-op; the method stays callable (non-breaking) but is no
  longer advertised as working in `API.md` or the `core.mdx` reference table.
- _(patch)_ Cleaned AI writing tells from docs and code comments; removed prose em dashes repo-wide.

## 0.3.0

<sub>2026-08-20</sub>

- _(minor)_
  Added on("error", fn) subscriber hook so the __error death signal is observable, including construction-time deaths (seeded to late subscribers) and cleared by recover().
- _(minor)_
  Deleted the internal registry and its `@mantaq/core/internal` entry point. Output fan-out is now a public `on("output")` subscriber hook; actors gained public `inject(event)` and terminal `dispose()`.
- _(patch)_
  Reduced published bundle size of @mantaq/core by minifying dist output and marking packages side-effect-free for consumer tree-shaking.

## 0.2.0

<sub>2026-08-13</sub>

- _(minor)_
  Added actor recovery, transition observability, snapshot state payloads, and hardened clocks against invalid ms; fixed error-report accuracy and made the test harness context-generic. Banned console.* in library src — failures now throw (misconfiguration) or route to the error state (runtime), with platform-matching clock delay clamping.
- _(minor)_
  Effects run on every state entry — initial state at construction, terminal states included. __error is final and fires done.

## 0.1.0

<sub>2026-08-12</sub>

- _(minor)_
  Breaking: events are now envelopes { type, payload } instead of flat { id, ...payload }. EventRef.id renamed to .type. Payload id can no longer be clobbered by the event type. All payload reads move to event.payload.*
- _(minor)_
  Added universal terminal error state for contained user errors; send() no longer throws and errors surface via snapshot().error.
- _(patch)_ Fix README examples mutating context in place, defeating ref-equality change detection
- _(patch)_ Fixed exports in committed package.json pointing at missing dist; vp pack rewrites them at publish time

## 0.0.3

<sub>2026-08-09</sub>

- _(patch)_
  Context writes now emit change even when set() receives the same reference — in-place mutation of a class-instance context is detectable by writing through set(). Change detection stays reference-identity; deep comparison of arbitrary context values is not supported.

## 0.0.2

<sub>2026-08-09</sub>

- _(patch)_ Effects now receive the state's declared payload type (no cast needed in m.effect).
- _(patch)_ Fixed flaky, slow stryker mutation runs (related-file collection + shared cache).
- _(patch)_
  Context in handlers and effects is now a handle (`context.get()` / `context.set()`), and `set()` replaces the whole context — so context writes emit a `change` event even without a transition. Snapshots now carry `context`, and change handlers receive the previous snapshot (`(snapshot, prev)`) for identity comparison.

## 0.0.1

<sub>2026-08-09</sub>

- _(patch)_
  First 0.0.1 release: actor-model state machine runtime (hierarchical states, events, effects, virtual clock) with sugar helpers, graph traversal/coverage, test harness, seeded property-based testing, and the shared Either utility — all north-star quality gates enforced.
