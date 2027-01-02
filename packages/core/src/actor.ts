import type {
  AnyActor,
  Snapshot,
  SubscriberEventName,
  SubscriberHandler,
} from "./actor-internal.ts";
import type {
  CreatedOf,
  Entry,
  ErrorInfo,
  ErrorReason,
  ErrorState,
  FreeState,
  LastKnownState,
  StepResult,
} from "./actor-types.ts";
import { ActorBuilder } from "./builder.ts";
import type { EffectEntry, SetupFn } from "./builder.ts";
import type { Clock } from "./clock.ts";
import { Context } from "./context.ts";
import { parseTarget } from "./dispatch.ts";
import { runEffects } from "./effects.ts";
import type { AnyEventRef } from "./event.ts";
import type { InternalEvent } from "./index.ts";
import { parseContextOption } from "./parse-context-option.ts";
import { InternalQueue } from "./queue.ts";
import { buildSnapshot } from "./snapshot.ts";
import { StateRef, isStateRef } from "./state.ts";
import type { AnyStateRef } from "./state.ts";
import { Subscribers } from "./subscribers.ts";
import { createAbortController } from "./abort.ts";
import { VirtualClock } from "./virtual-clock.ts";
import { Either } from "@mantaq/utils";

export { VirtualClock };
export type { Clock, Snapshot, AnyActor };

export type InitialState<S extends AnyStateRef> = FreeState<S> | Entry<S>;

function resolveInitial<S extends AnyStateRef>(initial: S | { state: S }): S {
  if ("state" in initial) {
    return initial.state;
  }
  return initial;
}

/**
 * Assert-style precondition. An undeclared initial state is a programmer bug
 * raised before any actor exists that could enter `__error`, so it cannot be
 * returned as a value
 */
function isInitialDeclared(names: ReadonlySet<string>, options: { candidate: AnyStateRef }): true {
  if (!names.has(options.candidate.name)) {
    throw new Error(
      `[Actor] initial state "${options.candidate.name}" not found in declared states [${[...names].join(", ")}]`,
    );
  }
  return true;
}

/** `m.any()` handlers are stored under "Any" and a dead actor is in "__error", so no state can have these names. */
function isReservedName(name: string): boolean {
  return name === "Any" || name === "__error";
}

function hasNoReservedName(names: readonly string[]): true {
  const taken = names.find(isReservedName);
  if (taken !== undefined) throw new Error(`[Actor] state name "${taken}" is reserved`);
  return true;
}

export interface ActorOptions<
  States extends readonly AnyStateRef[],
  Inputs extends readonly AnyEventRef[],
  Internal extends readonly AnyEventRef[],
  Outputs extends readonly AnyEventRef[],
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

interface InternalActorOptions<
  States extends readonly AnyStateRef[],
  Inputs extends readonly AnyEventRef[],
  Internal extends readonly AnyEventRef[],
  Outputs extends readonly AnyEventRef[],
  ActorContext = Record<string, unknown>,
> extends Omit<ActorOptions<States, Inputs, Internal, Outputs, ActorContext>, "setup"> {
  transitions: TransitionDispatch<States, ActorContext>;
  targets: Record<string, Record<string, string[]>>;
  effects: Record<string, Array<EffectEntry<ActorContext>>>;
}

type TransitionDispatch<States extends readonly AnyStateRef[], ActorContext> = Record<
  string,
  Record<string, TransitionStepFn<States, ActorContext> | undefined>
>;

type TransitionStepFn<States extends readonly AnyStateRef[], ActorContext> = (
  event: InternalEvent,
  options: {
    context: Context<ActorContext>;
    actor: AnyActor<ActorContext>;
    state: { name: string; payload: unknown };
  },
) => StepResult<States[number]>;

interface StepOutcome {
  transitioned: boolean;
  target?: string;
  effects?: string[];
}

export interface Actor<
  States extends readonly AnyStateRef[],
  Inputs extends readonly AnyEventRef[],
  Internal extends readonly AnyEventRef[] = readonly [],
  Outputs extends readonly AnyEventRef[] = readonly [],
  ActorContext = Record<string, unknown>,
  Time extends Clock | undefined = Clock | undefined,
> extends AnyActor<ActorContext> {
  state: States[number] | ErrorState;
  /** Time exists only when `Actor({ clock })` was given one. */
  readonly clock: Time;
  readonly context: ActorContext;
  readonly regions: Record<string, AnyActor>;
  readonly options: InternalActorOptions<States, Inputs, Internal, Outputs, ActorContext>;
  on<E extends SubscriberEventName>(
    event: E,
    options: { fn: SubscriberHandler<ActorContext, E> },
  ): () => void;
  settled(): Promise<void>;
  pendingEffectCount(): number;
  send(event: CreatedOf<Inputs[number]>): void;
  /** The state is entered without a payload, so one that needs a payload is no target. */
  recover(target: { state: FreeState<States[number]>; context: ActorContext }): void;
  snapshot(): Snapshot<ActorContext>;
  inject(event: InternalEvent): void;
  dispose(): void;
}

/** A callback for a clock to keep: once released, it holds nothing of the actor. */
function releasable(run: () => void): { call: () => void; release: () => void } {
  let current: (() => void) | undefined = run;
  return { call: () => current?.(), release: () => void (current = undefined) };
}

export function Actor<
  const States extends readonly AnyStateRef[],
  const Inputs extends readonly AnyEventRef[],
  const Internal extends readonly AnyEventRef[] = readonly [],
  const Outputs extends readonly AnyEventRef[] = readonly [],
  ActorContext = Record<string, unknown>,
  Time extends Clock | undefined = undefined,
>(
  options: ActorOptions<States, Inputs, Internal, Outputs, ActorContext, Time>,
): Actor<States, Inputs, Internal, Outputs, ActorContext, Time> {
  const builder = ActorBuilder<States, Inputs, Internal, Outputs, ActorContext, Time>();
  options.setup(builder);
  const built = builder.build();

  const actorOptions: InternalActorOptions<States, Inputs, Internal, Outputs, ActorContext> = {
    ...options,
    transitions: built.transitions,
    targets: built.targets,
    effects: built.effects,
  };

  const internalIds = new Set((options.internal ?? []).map((entry) => entry.type));
  const inputIds = new Set(options.inputs.map((entry) => entry.type));
  const internalBudget = options.internalBudget ?? 10_000;
  const clock = options.clock;
  const clockDrain = releasable(drain);

  let currentState: States[number] | ErrorState;
  let currentPayload: unknown;
  let contextValue = parseContextOption<ActorContext>(options.context);
  let last: [state: AnyStateRef, payload: unknown];
  let regionActors: Record<string, AnyActor> = {};
  const queue = InternalQueue();
  const subs = Subscribers<ActorContext>();
  let effectAbort: AbortController | undefined;
  let draining = false;
  /** True while a step is live: events raised in it wait in the queue until its transition is reported. An error or `dispose` ends it. */
  let stepping = false;
  let pendingEffects: Array<Promise<void>> = [];
  let errorInfo: ErrorInfo | undefined;
  let lastEntry: LastKnownState | undefined;
  let disposed = false;
  let contextWritten = false;

  const errorState: ErrorState = StateRef<"__error", unknown, true>("__error", { isFinal: true });

  const contextHandle = Context<ActorContext>({
    get: () => contextValue,
    set: (value: ActorContext) => {
      contextValue = value;
      contextWritten = true;
    },
  });

  const targetNames = Object.values(built.targets).flatMap((events) =>
    Object.values(events).flat(),
  );
  hasNoReservedName([...options.states.map(({ name }) => name), ...targetNames]);
  const initState = resolveInitial(options.initial);
  isInitialDeclared(new Set(options.states.map((entry) => entry.name)), { candidate: initState });
  currentState = initState;
  currentPayload = "payload" in options.initial ? options.initial.payload : undefined;
  last = [initState, currentPayload];
  // Registered only after the checks above: a throwing constructor must not leave a drain on a shared clock.
  clock?.setDrain?.(clockDrain.call);

  if (options.regions) {
    for (const [key, child] of Object.entries(options.regions)) {
      regionActors[key] = child;
      child.on("output", {
        fn: (event) => {
          queue.push(event);
          drain();
        },
      });
    }
  }

  const publicActor: Actor<States, Inputs, Internal, Outputs, ActorContext, Time> = {
    get state(): States[number] | ErrorState {
      return currentState;
    },
    clock: options.clock as Time,
    get regions(): Record<string, AnyActor> {
      return regionActors;
    },
    get context(): ActorContext {
      return contextValue;
    },
    get options(): InternalActorOptions<States, Inputs, Internal, Outputs, ActorContext> {
      return actorOptions;
    },

    on<E extends SubscriberEventName>(
      event: E,
      subscriber: { fn: SubscriberHandler<ActorContext, E> },
    ): () => void {
      const cases: {
        [K in SubscriberEventName]: (fn: SubscriberHandler<ActorContext, K>) => () => void;
      } = {
        change: (fn) => subs.addChange(fn),
        done: (fn) => subs.addDone(fn),
        transition: (fn) => subs.addTransition(fn),
        error: (fn) => subs.addError(fn),
        output: (fn) => subs.addOutput(fn),
      };
      return cases[event](subscriber.fn);
    },

    settled(): Promise<void> {
      return settled();
    },

    pendingEffectCount(): number {
      return pendingEffects.length;
    },

    send(event: CreatedOf<Inputs[number]>): void {
      if (disposed) return;
      if (internalIds.has(event.type) && !inputIds.has(event.type)) {
        return enterError("unhandled", { event, error: new Error("[Actor] internal event sent") });
      }
      if (stepping) return queue.push(event);
      dispatch(event);
      emitChangeIfDirty();
    },

    recover,

    snapshot(): Snapshot<ActorContext> {
      return snapshot();
    },

    inject(event: InternalEvent): void {
      inject(event);
    },

    dispose(): void {
      dispose();
    },
  };

  // Enter the initial state like any other entry: run all effects, handle what they emitted, then seed.
  stepping = true;
  runEffectList({ type: "__init" }, { payloadForState: currentPayload });
  stepping = false;
  drain();
  subs.seed(snapshot());

  function emitChangeIfDirty(): void {
    const moved = currentState !== last[0] || !Object.is(currentPayload, last[1]);
    if (!moved && !contextWritten) return;
    last = [currentState, currentPayload];
    contextWritten = false;
    subs.emitChange(snapshot());
  }

  /**
   * Restore a live state after `__error`. DANGER: caller supplies state and
   * context, breaking determinism. Effects not re-run. Processing resumes on
   * next event
   */
  function recover(target: { state: States[number]; context: ActorContext }): void {
    if (errorInfo === undefined || disposed) return;
    effectAbort?.abort();
    effectAbort = undefined;
    queue.clear();
    errorInfo = undefined;
    currentState = target.state;
    currentPayload = undefined;
    contextValue = target.context;
    last = [target.state, undefined];
    contextWritten = false;
    lastEntry = undefined;
    pendingEffects = [];
    subs.emitChange(snapshot());
  }

  function dispatch(event: InternalEvent): void {
    if (errorInfo !== undefined || currentState.isFinal) return;
    // Passed as is, an event keeps its brand for `is()`; the copy that adds a payload loses it.
    const normalized = event.payload === undefined ? { ...event, payload: {} } : event;
    const from = currentState.name;
    const previous = lastEntry;
    const wasStepping = stepping;
    lastEntry = { state: currentState, context: contextValue };
    try {
      const transitions = actorOptions.transitions;
      const stateTransition = transitions[currentState.name]?.[event.type];
      const anyTransition = transitions["Any"]?.[event.type];
      stepping = true;
      const handled = Boolean(stateTransition || anyTransition);
      const outcome = step(normalized, { stateTransition, anyTransition });
      maybeEmitTransition(normalized, { from, handled, outcome });
      // An input with no handler here is ignored by design (broadcast fan-out, cross-state sends).
      if (!handled && internalIds.has(event.type)) {
        enterError("unhandled", {
          event,
          error: new Error(
            `[Actor] internal event "${event.type}" emitted but no handler in state "${currentState.name}"`,
          ),
        });
      }
    } finally {
      lastEntry = previous;
      stepping &&= wasStepping;
    }
    if (queue.length > 0) drain();
  }

  function step(
    normalized: InternalEvent,
    handlers: {
      stateTransition: TransitionStepFn<States, ActorContext> | undefined;
      anyTransition: TransitionStepFn<States, ActorContext> | undefined;
    },
  ): StepOutcome {
    const stateOutcome = handlers.stateTransition
      ? applyStateStep(normalized, { transition: handlers.stateTransition })
      : { applied: false, target: undefined, effects: undefined };
    if (!stepping) return { transitioned: false };
    const anyOutcome = applyAnyStep(normalized, {
      transition: handlers.anyTransition,
      allowTransition: !stateOutcome.applied,
    });
    return {
      transitioned: stateOutcome.applied || anyOutcome.transitioned,
      target: stateOutcome.target ?? anyOutcome.target,
      effects: stateOutcome.effects ?? anyOutcome.effects,
    };
  }

  function maybeEmitTransition(
    event: InternalEvent,
    info: { from: string; handled: boolean; outcome: StepOutcome },
  ): void {
    if (!stepping || !info.handled) return;
    subs.emitTransition({
      event,
      from: info.from,
      to: info.outcome.target ?? currentState.name,
      transitioned: info.outcome.transitioned,
      effects: info.outcome.effects ?? [],
    });
  }

  function applyStateStep(
    event: InternalEvent,
    handler: { transition: TransitionStepFn<States, ActorContext> },
  ): { applied: boolean; target?: string; effects?: string[] } {
    let applied = false;
    let target: string | undefined;
    let effects: string[] | undefined;
    guardFailure("transition", {
      event,
      operation: () => {
        const next = handler.transition(event, {
          context: contextHandle,
          actor: selfReference(),
          state: { name: currentState.name, payload: currentPayload },
        });
        if (!stepping) return;
        if (next.emit) queue.push(...next.emit);
        if (next.state) {
          const entered = applyTransition(event, { step: next });
          target = entered.target;
          effects = entered.effects;
          applied = true;
        }
      },
    });
    return { applied, target, effects };
  }

  function applyAnyStep(
    event: InternalEvent,
    handler: {
      transition: TransitionStepFn<States, ActorContext> | undefined;
      allowTransition: boolean;
    },
  ): StepOutcome {
    if (handler.transition === undefined) return { transitioned: false };
    const transition = handler.transition;
    let transitioned = false;
    let target: string | undefined;
    let effects: string[] | undefined;
    guardFailure("transition", {
      event,
      operation: () => {
        const next = transition(event, {
          context: contextHandle,
          actor: selfReference(),
          state: { name: currentState.name, payload: currentPayload },
        });
        if (!stepping) return;
        if (next.emit) queue.push(...next.emit);
        if (next.state && handler.allowTransition) {
          const entered = applyTransition(event, { step: next });
          target = entered.target;
          effects = entered.effects;
          transitioned = true;
        }
      },
    });
    return { transitioned, target, effects };
  }

  function snapshot(): Snapshot<ActorContext> {
    return buildSnapshot({
      stateRef: currentState,
      regions: regionActors,
      context: contextValue,
      error: errorInfo,
      payload: currentPayload,
    });
  }

  function applyTransition(
    event: InternalEvent,
    next: { step: StepResult<States[number]> },
  ): { target?: string; effects?: string[] } {
    const resolved = parseTarget<States[number]>(next.step);
    if (!resolved) return {};
    if (!isStateRef(resolved.state)) {
      enterError("transition", { event, error: new Error("invalid transition target") });
      return {};
    }
    if (isReservedName(resolved.state.name)) {
      enterError("transition", {
        event,
        error: new Error(`[Actor] state name "${resolved.state.name}" is reserved`),
      });
      return {};
    }
    effectAbort?.abort();
    currentState = resolved.state;
    const target = currentState.name;
    currentPayload = resolved.payload;
    lastEntry = { state: currentState, context: contextValue };
    const ran = runEffectList(event, { payloadForState: resolved.payload });
    if (resolved.state.isFinal && stepping) subs.emitDone();
    return { target, effects: ran };
  }

  function runEffectList(event: InternalEvent, options: { payloadForState: unknown }): string[] {
    if (disposed) return [];
    const list = actorOptions.effects[currentState.name];
    if (!list) {
      effectAbort = undefined;
      return [];
    }
    const abort = createAbortController();
    effectAbort = abort;
    const result = runEffects<ActorContext>({
      effects: { [currentState.name]: list },
      state: currentState,
      statePayload: options.payloadForState,
      event,
      context: contextHandle,
      emit: (emitted: InternalEvent) => {
        if (errorInfo !== undefined || abort.signal.aborted) return;
        queue.push(emitted);
        drain();
      },
      clock,
      abort,
      onError: (failure: unknown) => enterError("effect", { event, error: failure }),
    });
    for (const promise of result.pending) {
      pendingEffects.push(promise);
      void promise
        .finally(() => {
          const position = pendingEffects.indexOf(promise);
          if (position !== -1) pendingEffects.splice(position, 1);
        })
        .catch(() => {});
    }
    return result.ran;
  }

  function drain(): void {
    const isBusy = draining || stepping;
    if (isBusy || disposed) return;
    draining = true;
    try {
      let count = 0;
      queue.processCancellable((event) => {
        if (errorInfo !== undefined) return false;
        if (count >= internalBudget) {
          enterError("budget", { event, error: new Error("internal event budget exceeded") });
          return false;
        }
        count++;
        if (internalIds.has(event.type) || inputIds.has(event.type)) {
          dispatch(event);
        } else {
          guardFailure("output", { event, operation: () => subs.emitOutput(event) });
        }
        return errorInfo === undefined;
      });
    } finally {
      draining = false;
      emitChangeIfDirty();
    }
  }

  /**
   * Runs `fn` and routes a thrown failure into the error state. Handlers are
   * user code of unbounded shape, so a failure here is an expected outcome and
   * arrives as the Either-style left value captured by `Either.from`
   */
  function guardFailure(
    reason: ErrorReason,
    options: { event: InternalEvent; operation: () => void },
  ): void {
    const attempt = Either.from(() => (options.operation(), true));
    if (attempt[0] === undefined) return;
    enterError(reason, { event: options.event, error: attempt[0] });
  }

  function enterError(reason: ErrorReason, failure: Pick<ErrorInfo, "event" | "error">): void {
    if (errorInfo !== undefined) return;
    const known = lastEntry ?? { state: currentState, context: contextValue };
    const info: ErrorInfo = {
      error: failure.error,
      state: known.state,
      context: known.context,
      event: failure.event,
      reason,
    };
    errorInfo = info;
    stepping = false;
    effectAbort?.abort();
    currentState = errorState;
    currentPayload = undefined;
    last = [errorState, undefined];
    contextWritten = false;
    subs.emitError(info);
    // A subscriber may recover the actor; then the rest of the error is no longer news.
    if (errorInfo === info) subs.emitChange(snapshot());
    if (errorInfo === info) subs.emitDone();
  }

  function inject(event: InternalEvent): void {
    if (disposed) return;
    queue.push(event);
    drain();
  }

  /** Stop for good: abort effect, clear queue and subscribers. Later sends ignored. */
  function dispose(): void {
    if (disposed) return;
    disposed = true;
    stepping = false;
    effectAbort?.abort();
    effectAbort = undefined;
    for (const child of Object.values(regionActors)) child.dispose();
    regionActors = {};
    queue.clear();
    subs.clear();
    pendingEffects = [];
    clockDrain.release();
  }

  function settled(): Promise<void> {
    return queue.settled().then(() => {
      if (pendingEffects.length === 0) return;
      return Promise.all(pendingEffects).then(() => settled());
    });
  }

  /**
   * Handlers receive the live actor through their options. The public surface
   * structurally satisfies the runtime contract, so no wrapper is needed.
   */
  function selfReference(): AnyActor<ActorContext> {
    return publicActor;
  }

  return publicActor;
}
