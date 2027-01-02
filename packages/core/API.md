# `@mantaq/core` Public API Contract

The frozen, hand-curated public surface of `@mantaq/core`. Everything here is
stable; anything not here is not public.

Single entry point: `packages/core/src/index.ts`. A name exported there and
absent here is a guard violation, and vice versa.

## Values

### Actor

The runtime: current state, context, queue, clock, regions, effects. A plain function: no `new`. `on("change", { fn })` also calls `fn` once when you subscribe, with the current snapshot.

```ts
function Actor<
  const States extends readonly AnyStateRef[],
  const Inputs extends readonly AnyEventRef[],
  const Internal extends readonly AnyEventRef[] = readonly [],
  const Outputs extends readonly AnyEventRef[] = readonly [],
  ActorContext = Record<string, unknown>,
  Time extends Clock | undefined = undefined,
>(
  options: ActorOptions<States, Inputs, Internal, Outputs, ActorContext, Time>,
): Actor<States, Inputs, Internal, Outputs, ActorContext, Time>;

interface Actor<
  States,
  Inputs,
  Internal,
  Outputs,
  ActorContext,
  Time,
> extends AnyActor<ActorContext> {
  state: States[number] | ErrorState;
  /** Only when `clock` was given; `undefined` otherwise. */
  readonly clock: Time;
  readonly context: ActorContext;
  readonly regions: Record<string, AnyActor>;
  /** The options above plus the built maps, for tooling. See BuiltMaps. */
  readonly options: object;
  send(event: CreatedOf<Inputs[number]>): void;
  snapshot(): Snapshot<ActorContext>;
  on(
    event: "change",
    options: { fn: (snapshot: Snapshot<ActorContext>, prev: Snapshot<ActorContext>) => void },
  ): () => void;
  on(event: "done", options: { fn: () => void }): () => void;
  on(event: "transition", options: { fn: (info: TransitionInfo) => void }): () => void;
  on(event: "error", options: { fn: (info: ErrorInfo) => void }): () => void;
  on(event: "output", options: { fn: (event: InternalEvent) => void }): () => void;
  inject(event: InternalEvent): void;
  recover(target: { state: /* a state that needs no payload */; context: ActorContext }): void;
  settled(): Promise<void>;
  pendingEffectCount(): number;
  dispose(): void;
}
const a = Actor({
  inputs: [click],
  states: [idle],
  initial: idle,
  setup: (m) => m.state(idle).on(click, { handler: () => ({}) }),
});
a.send(click.create());
```

### VirtualClock

Deterministic `Clock` for tests. Time advances only when you say so; drive the machine without sleeping. Delay semantics: `NaN` and `±Infinity` **throw** `RangeError` (programmer error); negative and `0` clamp to `0` for timeouts (fire at the next advance) and to a `1ms` floor for intervals (a `0ms` interval would spin the synchronous advance loop forever). Finite positive values schedule at their real deadline.

```ts
function VirtualClock(): VirtualClock;

interface VirtualClock extends Clock {
  advance(ms: number): void; // fire everything due, then drain
  hasPending(): boolean;
  pendingTimers(): Array<{ id: number; deadline: number; ms: number; eventName?: string }>;
  setDrain(fn: () => void): void;
}
const clock = VirtualClock();
clock.setTimeout(10, { cb: () => {} });
clock.advance(10); // fires now, synchronously
```

### machine

Names a machine and builds fresh actors. `create` always receives a `clock`: real time unless the caller passes one (tests and tools pass a `VirtualClock`). Every `create` option except `clock` must be optional, so tests and tools can always build the machine.

```ts
function machine<Id extends string, Made, Options extends object = {}>(
  id: Id,
  definition: { create: (options: Options & { clock: Clock }) => Made },
): Machine<Id, Omit<Options, "clock">, Made>;
export const meal = machine("meal", { create: () => ({ actor: Actor({/* … */}) }) });
const { actor } = meal.create();
const timed = light.create({ clock: VirtualClock() });
```

### Machine

What `machine()` returns: an `id` and a `create` that builds a fresh `{ actor, ...others }`.

```ts
interface Machine<Id extends string, Options extends object, Made> {
  readonly id: Id;
  create(options?: Options & { clock?: Clock }): Made;
}
const id: "meal" = meal.id;
```

### state

Factory for `StateRef`. Curried: name first, payload type second via generic call. Literal name preserved for the type layer.

```ts
function state<const T extends string>(id: T): <Payload = unknown>() => StateRef<T, Payload, false>;
const idle = state("idle")();
const ready = state("ready")<{ n: number }>();
```

### StateRef

A declared state: literal name, optional payload, finality. The name is the type, so `actor.state` unions correctly. `Any` and `__error` are reserved: `Actor` throws for a state with one of these names.

```ts
interface StateRef<T extends string = string, Payload = unknown, IsFinal extends boolean = false> {
  readonly name: T;
  readonly isFinal: IsFinal;
  regions(options: Record<string, { initial: string; states: Record<string, AnyStateRef> }>): this;
  final(): StateRef<T, Payload, true>;
  create(payload: Payload): { state: StateRef<T, Payload, IsFinal>; payload: Payload };
}
const done = state("done")().final();
const entered = ready.create({ n: 1 });
```

### isStateRef

Type guard: narrows `unknown` to `StateRef`. Only a ref that `state()` made passes; an object of the same shape does not.

```ts
function isStateRef(anyValue: unknown): anyValue is StateRef;
isStateRef(idle); // true
isStateRef({ name: "fake" }); // false
```

### event

Factory for `EventRef`. Same curry shape as `state`; payload must be `object | void`, payload-less by default.

```ts
function event<const T extends string>(
  type: T,
): <Payload extends object | void = void>() => EventRef<T, Payload>;
const click = event("CLICKED")(); // no payload
const move = event("MOVE")<{ x: number; y: number }>();
```

### EventRef

A declared event: literal type plus optional payload. Creates the event objects `send` accepts and handlers receive.

```ts
interface EventRef<T extends string = string, Payload extends object | void = void> {
  readonly type: T;
  create(): Payload extends void ? { type: T } : void;
  create(payload: Payload): Payload extends void ? { type: T } : { type: T; payload: Payload };
  is(anyEvent: unknown): anyEvent is CreatedOfEvent<T, Payload>;
}
const evt = move.create({ x: 1, y: 2 }); // { type: "MOVE", payload: { x: 1, y: 2 } }
if (move.is(evt)) evt.payload.x; // narrowed
```

`is()` is true only for the object `create()` made. A payload-less event (no payload, or `undefined`) reaches handlers, effects and `on("transition")` as a copy with `payload: {}`, for which `is()` is false: compare `event.type` there. A `null` payload reaches them as `null`, on the object that was sent.

### Context

User land. The record you pass to the constructor, mutated freely in handlers. The handle passed to transition handlers and effects as `{ context }`. `get()` returns the live record; `set(value)` is the write signal. Calling `set()` emits a `change` event even when the reference is unchanged (so an object mutated in place still signals by being passed to `set`). Context is never deep-compared.

```ts
interface Context<T> {
  get(): T;
  set(value: T): void;
}
m.state(idle).on(tick, {
  handler: (_e, { context }) => {
    const s = context.get();
    s.count += 1;
    context.set(s);
    return {};
  },
});
```

## Types

### Snapshot

Read-only view of actor state: `path` is the state-name chain from the root, `context` is the current context reference, `payload` is the payload the current state was entered with (present only when the transition carried one), `regions` nests child snapshots, `done` appears once a final state is reached. `error` appears once the machine dies into the error state. The actor stops processing and every later `send` is a no-op.

```ts
interface Snapshot<C = unknown> {
  path: string[];
  context: Readonly<C>;
  payload?: unknown;
  regions: Record<string, Snapshot<unknown>>;
  done?: boolean;
  error?: ErrorInfo;
}
```

`context` is the live context object, not a copy, typed `Readonly<C>`. Parts a handler did not replace keep their identity from one snapshot to the next, so subscribers can compare references. Do not mutate it from a subscriber; change context through handlers.

`done` and `error` are not mutually exclusive: the machine sets `error` when it dies, and the error state is itself terminal, so `done` is also set. `done` alone means the machine completed successfully; `error` means it died. The machine is dead either way. Sends are ignored.

### ErrorInfo

What the machine records when it dies into the error state: the thrown value, the state and context at the point of failure (the state being entered when its effect or handler threw, post-step, so error reports reflect what actually ran), the bad event, and why the machine died.

```ts
interface ErrorInfo {
  error: unknown;
  state: AnyStateRef;
  context: unknown;
  event: InternalEvent;
  reason: ErrorReason;
}
const snap = actor.snapshot();
if (snap.error) {
  snap.error.reason; // why the machine died
  snap.error.state.name; // the state at the point of failure
  snap.error.event.type; // the bad event
}
```

### ErrorState

The built-in terminal state the machine enters on any runtime error: a user handler or effect threw; the internal budget was exhausted; an output handler threw; or an internal event was emitted with no handler. It is not a declared state. It is synthesized by the actor. It is final: `snapshot().done` is true and the `done` event fires, so parents and maps can reap it. The machine is dead: remaining queued events are dropped, effects are aborted, and every subsequent `send` is a no-op.

Subscribers are watchers. They only read snapshots, never change the machine, so a subscriber throw is swallowed and never affects the machine or its callers. External events with no handler in the current state are likewise ignored by design (broadcast fan-out, cross-state sends). Every other failure is loud: misconfiguration throws at construction, invalid clock input is clamped platform-style, and runtime user-code errors route to the error state.

```ts
type ErrorState = StateRef<"__error", unknown, true>;
const dead = actor.snapshot().path[0] === "__error";
```

Errors never escape `send()`. They become the error state. Check `snapshot().error` to observe a failure. It is deterministic (same inputs, same trace).

### ErrorReason

The `reason` field of `ErrorInfo`: which boundary the machine died on.

```ts
type ErrorReason =
  | "transition"
  | "effect"
  | "budget"
  | "output"
  | "internal"
  | "async"
  | "unhandled";
```

### TransitionInfo

What `on("transition", { fn })` reports for one handled event.

```ts
interface TransitionInfo {
  event: InternalEvent;
  from: string;
  to: string;
  transitioned: boolean;
  /** Names of effects invoked on entry into `to`, in registration order. */
  effects: string[];
}
```

### TransitionResult

What a transition handler returns: an optional target state with its payload, and/or events to emit. A target that declares a payload must get one of that type: a wrong or a missing payload does not compile. Each target in `to` is checked against its own payload. Each `emit` entry is a created event, so a declared event with a payload must be emitted with that payload; the declared `AllowedEmit` constrains the `type`.

```ts
const loaded = state("loaded")<{ user: string }>();

handler: () => ({ state: loaded, payload: { user: "Ann" } }); // or loaded.create({ user: "Ann" })
handler: () => ({ state: loaded }); // error: Property 'payload' is missing in type ...
handler: () => ({ state: loaded, payload: { usr: 1 } }); // error: 'usr' does not exist in type '{ user: string; }'
```

- A state declared without a payload type (`state("idle")()`) has the payload `unknown`: it needs none and takes any. `state("idle")<void>()` takes none.
- A payload type that includes `undefined` may be left out.
- To stay and change the payload, name the current state in `to` and in the result: `{ state: loaded, payload }`. That is a self-transition, so its effects run again. A payload without a state does not compile.
- A payload given both in `state.payload` and beside `state` kills the machine with an error naming both places. A payload beside `{ state }` with none of its own is used.
- A state of type `AnyStateRef` (any name, `unknown` payload) and events passed to `inject` are not checked: `inject` is for events from outside, whose type the machine cannot know.
- A helper that is generic in the state itself (`<S extends AnyStateRef>`) cannot return `{ state }`, since `S` may need a payload. Make it generic in the name or the payload: `StateRef<Name>`, `StateRef<"loaded", P>`.

### ActorOptions

The options of `Actor`, as a nameable type.

```ts
interface ActorOptions<
  States,
  Inputs,
  Internal,
  Outputs,
  ActorContext = Record<string, unknown>,
  Time extends Clock | undefined = Clock | undefined,
> {
  inputs: Inputs;
  outputs?: Outputs;
  internal?: Internal;
  states: States;
  context?: ActorContext;
  initial: InitialState<States[number]>;
  clock?: Time;
  internalBudget?: number;
  setup: SetupFn<States, Inputs, Internal, Outputs, ActorContext, NoInfer<Time>>;
  regions?: Record<string, AnyActor>;
}
```

`internalBudget` (default 10 000) is the most queued events one run handles before control returns to the caller; the next one ends the actor with the reason `budget`. A loop that goes through an `await` or a timer starts a new count each round, so the budget does not end it.

### InitialState

The `initial` option type: a bare `StateRef`, or `{ state, payload }`, which a state that declares a payload needs.

```ts
type InitialState<S extends AnyStateRef> =
  | /* each state of S that needs no payload */
  | { state: S; payload: /* the payload of that state */ };
```

### recover

`actor.recover({ state, context })` manually restores a dead machine. It is **inherently dangerous**. The caller injects state and context, so the trajectory is no longer deterministic ("same inputs, same trace" no longer holds). It is an explicit escape hatch for app-level recovery, not part of the normal flow. Prefer fixing the root cause and recreating the actor.

Recovery does **not** re-run the target state's effects and does not re-arm its timers. The machine resumes event processing only. Send an event (or transition through the state) to re-trigger effects. Recovering into the same state whose effect killed the machine is safe because nothing re-runs. The state gets no payload, so a state that needs one does not compile as a target.

```ts
actor.recover({ state: idle, context: { retries: 0 } });
```

### on("transition", { fn })

Observability hook fired for every **handled** event (matched a state or `m.any().on` handler), including self-transitions and no-op results, with the real event, internal events from effects included. `from` is the state before dispatch, `to` is the event's own transition target (captured before any cascade runs, so cascaded internal events each report their own `from`/`to` correctly). `transitioned` is true when a state step was applied (including self-transitions, whose effects re-run). `effects` lists the names of the target state's effects that actually ran on entry, in registration order. Not fired for dropped events. This is the instrumentation primitive behind `@mantaq/test`'s coverage.

```ts
actor.on("transition", {
  fn: ({ event, from, to, transitioned, effects }) => {
    console.log(`${from} --${event.type}--> ${to}${transitioned ? "" : " (no-op)"}`, effects);
  },
});
```

### on("error", { fn })

Fired once when the machine dies into the error state, with the `ErrorInfo` describing why. Pair it with `recover` for app-level recovery, or with `snapshot().error` for read-only observation (the error state is terminal, `done` is also set). Like all subscribers, a throw inside the handler is swallowed and never affects the machine.

```ts
actor.on("error", {
  fn: (info) => {
    console.error(`died on ${info.event.type}:`, info.error);
  },
});
```

### on("output", { fn })

Fires for **output** events. Events whose type is not a declared input or internal event. The primary source is regions: a parent actor automatically receives each child's declared outputs here (the child→parent wiring is built in). Any event pushed via `inject` whose type is neither an input nor an internal type also routes to output subscribers. This is the seam for fanning child work back up to a coordinator.

```ts
actor.on("output", {
  fn: (event) => {
    console.log(`child emitted ${event.type}`, event.payload);
  },
});
```

### inject

Push an event into the machine's internal queue and drain. If the event's type is a declared input or internal event it is dispatched like any other event; otherwise it routes to `on("output")` subscribers. It is the external bridge for feeding the machine events that originate outside the normal `send` path. E.g. a timer, a network callback, or a test harness. Called while a handler runs, the event waits until that step's transition is reported. `send` waits in the same way during any part of a step: a handler, an effect while its state is entered, an `on("transition")` subscriber. It returns before the event is handled, so the state read on the next line is still the current step's. No-op once the actor is `dispose`d.

```ts
actor.inject(sync.create({ peer: "alice" })); // declared internal/input -> dispatched
actor.inject(custom.create()); // undeclared type -> on("output")
```

### dispose

Permanently stop the actor: abort the effect signal, clear the queue and every subscriber, and dispose all child regions. After disposal, `send` and `inject` are no-ops. Call it when the machine is no longer needed (for example, on UI unmount in an app built with justus) so effect resources and child actors are released. A handler that disposes its own actor ends the step: the state it returns is not entered.

```ts
actor.dispose();
actor.send(click.create()); // ignored
```

### AnyActor

Structural handle for any actor. Regions, `context`, and `options`. `context` is the raw current value; write through the handler `context.set()` instead.

```ts
interface AnyActor<C = Record<string, unknown>> {
  state: AnyStateRef;
  clock?: Clock | undefined;
  regions: Record<string, AnyActor>;
  context?: C;
  send(event: InternalEvent): void;
  snapshot(): Snapshot<C>;
  on(
    event: "change",
    options: { fn: (snapshot: Snapshot<C>, prev: Snapshot<C>) => void },
  ): () => void;
  on(event: "done", options: { fn: () => void }): () => void;
  on(event: "transition", options: { fn: (info: TransitionInfo) => void }): () => void;
  on(event: "error", options: { fn: (info: ErrorInfo) => void }): () => void;
  on(event: "output", options: { fn: (event: InternalEvent) => void }): () => void;
  inject(event: InternalEvent): void;
  recover(target: { state: AnyStateRef; context: C }): void;
  settled(): Promise<void>;
  dispose(): void;
  options?: {
    transitions?: Record<string, Record<string, unknown>>;
    targets?: Record<string, Record<string, string[]>>;
    effects?: Record<string, unknown[]>;
    states?: ReadonlyArray<{ name: string; isFinal: boolean }>;
  };
}
```

### Clock

Abstraction over time so the machine is deterministic. `setDrain` is optional; `VirtualClock` uses it to flush the actor queue after `advance`.

```ts
interface Clock {
  setTimeout(
    ms: number,
    options: { cb: () => void; signal?: AbortSignal; eventName?: string },
  ): number;
  clearTimeout(id: number): void;
  setInterval(ms: number, options: { cb: () => void; signal?: AbortSignal }): number;
  clearInterval(id: number): void;
  now(): number;
  setDrain?(fn: () => void): void;
}
```

### ActorBuilder

The type-safe transition/effect registrar passed to `setup`. Targets validate against declared `States`/`Inputs`/`Internal`/`Outputs`. An undeclared target fails to compile.

`to` lists every state the handler may return. The handler's return type is narrowed to `to[number]`, so returning an unlisted state fails to compile; omit `to` for a handler that only stays. The builder records `to` in `BuiltMaps.targets`, so the full transition graph is static data: tooling reads it without running a handler.

```ts
interface ActorBuilder<States, Inputs, Internal, Outputs, ActorContext, Time = Clock> {
  state<S extends States[number]>(stateRef: S): StateBuilder<S>;
  any(): AnyStateBuilder;
}

interface AnyStateBuilder {
  on<
    E extends Inputs[number] | Internal[number],
    const To extends readonly States[number][] = readonly [],
  >(
    event: E,
    options: { to?: To; handler: Handler<To[number]> },
  ): this;
}

interface StateBuilder<S> extends AnyStateBuilder {
  effect<const E extends readonly Internal[number][] | undefined>(definition: {
    name: string;
    sends?: E;
    fn: EffectFn<ActorContext, PayloadOf<S>, EmitOf<E>, Time>;
  }): this;
}
// EmitOf<E> = the created events listed in `sends`; any InternalEvent when `sends` is omitted
// Handler<To> = (event, opts: { context: Context<ActorContext>; actor: AnyActor;
//   state: { name; payload } }) => TransitionResult<To> | void   // `state` is the current state
m.state(idle).on(click, {
  to: [active],
  handler: () => ({ state: active, emit: [pong.create()] }),
});
m.any().on(click, { to: [idle], handler: () => ({ state: idle }) });
m.state(active).effect({
  name: "markReady",
  sends: [],
  fn: ({ context }) => {
    const s = context.get();
    s.ready = true;
    context.set(s);
  },
});
```

### SetupFn

The setup callback type. Receives the builder and wires the machine; invoked by `Actor()` before any event can be sent.

```ts
type SetupFn<States, Inputs, Internal, Outputs, ActorContext, Time = Clock> = (
  m: ActorBuilder<States, Inputs, Internal, Outputs, ActorContext, Time>,
) => void;
```

### BuiltMaps

The built transition/effect registries produced by `ActorBuilder.build()`. Exposed on `actor.options` for tooling and diagnostics.

```ts
interface BuiltMaps<States extends readonly AnyStateRef[], ActorContext> {
  transitions: Record<string, Record<string, TransitionHandler<States, ActorContext>>>;
  /** Declared `to` state names per `[state][event]`; `Any` keys `m.any()`. */
  targets: Record<string, Record<string, string[]>>;
  /** `sends`: declared event types per effect; absent = not declared. */
  effects: Record<string, Array<{ name: string; sends?: string[]; fn: EffectFn<ActorContext> }>>;
}
```

### PayloadOf

Lifts a `StateRef` to its declared payload type. The type `m.state(s).effect` infers for `state.payload`.

```ts
type PayloadOf<S extends AnyStateRef> =
  S extends StateRef<infer _Name, infer Payload, infer _IsFinal> ? Payload : never;
```

### EventTypeOf

Lifts an `EventRef` to its declared `type` literal. The constraint on `emit` entries.

```ts
type EventTypeOf<E extends AnyEventRef> =
  E extends EventRef<infer Type, object | void> ? Type : never;
```

### TransitionHandler

A handler as the actor stores it, in [`BuiltMaps.transitions`](#builtmaps): it takes any event and may emit any event. It is for tools that read a machine, not for handlers you write: `.on()` knows the event, the current state and the events you may emit, so a handler annotated with `TransitionHandler` does not fit it.

It returns an object with the state to go to (optional: a state, or `{ state, payload }`), an optional payload and any events to emit (`emit`). The per-state payload checks of `TransitionResult` do not apply to it. A payload without a state is ignored; to change it and stay, name the current state.

```ts
type TransitionHandler<States extends readonly AnyStateRef[], ActorContext> = (
  event: InternalEvent,
  options: {
    context: Context<ActorContext>;
    actor: AnyActor<ActorContext>;
    state: { name: string; payload: unknown };
  },
) => {
  state?: States[number] | { state: States[number]; payload?: unknown };
  payload?: unknown;
  emit?: { type: string; payload?: unknown }[];
};
```

Type the `event` parameter if you use it, and leave the return type out or check the result against its target state with `satisfies`:

```ts
const onLoad = (event: CreatedOf<typeof load>) =>
  ({ state: loaded, payload: event.payload }) satisfies TransitionResult<typeof loaded>;

m.state(idle).on(load, { to: [loaded], handler: onLoad });
```

### AnyStateRef

The widened state type, for where any state is acceptable (regions, `AnyActor`).

```ts
type AnyStateRef = StateRef<string, unknown, boolean>;
```

### AnyEventRef

The widened event type.

```ts
type AnyEventRef = EventRef<string, object | void>;
```

### InternalEvent

Runtime event shape: `{ type: string; payload?: unknown }`. The structural contract the queue, effects, and region wiring move. Public despite the prefix; it is the allowlist exception. A payload-less event (`undefined`) is normalized to `payload: {}` at the dispatch boundary, so payload-reading handlers never hit `undefined`. A `null` payload is passed as is.

```ts
type InternalEvent = { type: string; payload?: unknown };
```

### CreatedOfEvent

The payload-carrying event object type: envelope `{ type, payload }`, or just `{ type }` when payload-less.

```ts
type CreatedOfEvent<T extends string, P> = P extends void ? { type: T } : { type: T; payload: P };
```

### EffectInput

Argument to every effect. `signal` ties lifetime to state exit; `emit` sends events back into the machine; `state` is the entered state, `event` caused it. Effects run exactly once per state entry. The initial state runs its effects at construction (`event` is the synthetic `{ type: "__init" }`); what they emit is handled once all of them ran, as on any entry, and terminal states run theirs on entry.

```ts
interface EffectInput<ActorContext, Payload = unknown, Emit = InternalEvent, Time = Clock> {
  signal: AbortSignal;
  state: { name: string; payload: Payload };
  event: InternalEvent;
  context: Context<ActorContext>;
  emit: (event: Emit) => void;
  /** Only when the actor was given a `clock`; an effect that uses it does not compile without one. */
  clock: Clock;
}
```

`Emit` narrows to the events listed in the effect's `sends`, so `emit` rejects any other event at
compile time. `sends: []` allows no emits. Without `sends`, `emit` accepts any `InternalEvent`.

`Payload` is inferred from the state's declared payload when the effect is registered with
`m.state(stateRef).effect({ name, fn })`. `state.payload` is typed, no cast needed. States declared without a
payload generic (`state("idle")()`) keep `payload: unknown`.

### EffectFn

An effect function, run on state entry; the signal aborts on state exit or actor halt. May return a promise for async work. A rejected promise is contained the same way as a synchronous throw and kills the machine.

```ts
type EffectFn<ActorContext, Payload = unknown, Emit = InternalEvent, Time = Clock> = (
  input: EffectInput<ActorContext, Payload, Emit, Time>,
) => void | Promise<void>; // or any thenable
m.state(loading).effect({
  name: "fetchUrl",
  fn: ({ signal, emit, state }) => {
    state.payload.url; // typed to loading's payload
    const t = setTimeout(() => emit(done.create()), 1000);
    signal.addEventListener("abort", () => clearTimeout(t));
  },
});
```

### NonFinalStateRef

Extracts only non-final members of a states array. The states you may still transition to.

```ts
type NonFinalStateRef<States extends AnyStateRef[]> = Extract<States[number], { isFinal: false }>;
```

### CreatedOf

Lifts an `EventRef` to its created event object. `Actor.send` uses it so only declared-input events are accepted.

```ts
type CreatedOf<E extends AnyEventRef> =
  E extends EventRef<infer Type, infer P> ? CreatedOfEvent<Type, P> : never;
```

## Surface rules

The goal, restated for the public surface. `scripts/vision-guard.ts`
enforces these mechanically; `typecheck.test.ts` enforces type = behavior. This
document is the oracle for API taste. The product.

- **Small surface.** `index.ts` is capped by an export budget. Every addition
  pays: it must earn its place and update this document.
- **No `Internal*` leaks.** Nothing named `Internal*` may be public except the
  allowlist, currently `InternalEvent`. `__`-prefixed members are internal
  plumbing, not API; treat as absent.
- **One way to do things.** No aliases, no competing APIs. If two exports do the
  same thing, one is a bug. Recipes compose primitives; they add no surface.
- **Type = behavior.** If it typechecks, it runs correct. The names, payloads,
  and literals above are the truth; runtime must match exactly. Forcing the
  compiler quiet is the wrong path. Refactor, never cast.
- **Freeze discipline.** Every entry above is a promise. Changing a signature or
  removing a name is breaking; do it deliberately, update this document in the
  same commit, and let the guard prove both in sync.
