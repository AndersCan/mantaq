import type { Clock } from "./clock.ts";
import type { Context } from "./context.ts";
import type { EventRef, CreatedOfEvent, InternalEvent } from "./index.ts";
import type { AnyStateRef, StateRef } from "./state.ts";

export type { Snapshot } from "./actor-internal.ts";
export type { Context };

export type CreatedOf<E extends EventRef<string, object | void>> =
  E extends EventRef<infer Type, infer P> ? CreatedOfEvent<Type, P> : never;

export type NonFinalStateRef<States extends AnyStateRef[]> = Extract<
  States[number],
  { isFinal: false }
>;

/** `clock` is there only when the actor was given one (`Time` is a `Clock`). */
export type EffectInput<
  ActorContext,
  Payload = unknown,
  Emit = InternalEvent,
  Time extends Clock | undefined = Clock,
> = {
  signal: AbortSignal;
  state: { name: string; payload: Payload };
  event: InternalEvent;
  context: Context<ActorContext>;
  emit: (event: Emit) => void;
} & ([Time] extends [Clock] ? { clock: Clock } : {});

export type EffectFn<
  ActorContext,
  Payload = unknown,
  Emit = InternalEvent,
  Time extends Clock | undefined = Clock,
> = (
  input: EffectInput<ActorContext, Payload, Emit, Time>,
) => void | Promise<void> | { then(onFulfilled: unknown, onRejected: unknown): unknown };
export type ErrorReason =
  | "transition"
  | "effect"
  | "budget"
  | "output"
  | "internal"
  | "async"
  | "unhandled";

export interface ErrorInfo {
  error: unknown;
  state: AnyStateRef;
  context: unknown;
  event: InternalEvent;
  reason: ErrorReason;
}

export interface TransitionInfo {
  event: InternalEvent;
  from: string;
  to: string;
  transitioned: boolean;
  /** Names of effects invoked on entry into `to`, in registration order. */
  effects: string[];
}
export type ErrorState = StateRef<"__error", unknown, true>;

export interface LastKnownState {
  state: AnyStateRef;
  context: unknown;
}
/** What the runtime reads from a handler's result, whatever its target states are. */
export interface StepResult<S extends AnyStateRef> {
  state?: S | { state: S; payload?: unknown };
  payload?: unknown;
  emit?: { type: string; payload?: unknown }[];
}

/** The states of `S` that accept a payload of type `P`. */
type Accepting<S, P> =
  S extends StateRef<string, infer Own, boolean> ? ([P] extends [Own] ? S : never) : never;

/** States that need no payload: they declare none, or one that may be undefined. */
export type FreeState<S> = Accepting<S, undefined>;

/** A state with its payload, as `state.create(payload)` returns it. */
export type Entry<S> =
  S extends StateRef<string, infer P, boolean>
    ? [undefined] extends [P]
      ? { state: S; payload?: P }
      : { state: S; payload: P }
    : never;

/** One member per target, so each payload is checked against its own state. */
type WithPayload<S, All = S> =
  S extends StateRef<string, infer P, boolean> ? { state: Accepting<All, P>; payload: P } : never;

/** A payload that fits every state of `S`: `{ state: flag ? a : b, payload }`. */
type SharedPayload<S> = (
  S extends StateRef<string, infer P, boolean> ? (payload: P) => void : never
) extends (payload: infer P) => void
  ? P
  : never;

/** A state that declares a payload must get one of that type. A payload needs its state. */
export type TransitionResult<
  AllowedState extends AnyStateRef = AnyStateRef,
  AllowedEmit extends string = string,
  Emit = { type: AllowedEmit; payload?: unknown },
> = { emit?: Emit[] } & (
  | { state?: FreeState<AllowedState> | Entry<AllowedState>; payload?: undefined }
  | WithPayload<AllowedState>
  | { state: AllowedState; payload: SharedPayload<AllowedState> }
);
