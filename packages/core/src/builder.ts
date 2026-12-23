import type { AnyActor } from "./actor-internal.ts";
import type { Clock } from "./clock.ts";
import type { Context, CreatedOf, EffectFn, TransitionResult } from "./actor-types.ts";
import type { AnyEventRef, EventRef, CreatedOfEvent, InternalEvent } from "./index.ts";
import type { RuntimeTransitionHandler } from "./parse-handler.ts";
import { parseEffectFn, parseTransitionHandler } from "./parse-handler.ts";
import type { AnyStateRef, StateRef } from "./state.ts";

export type EventTypeOf<E extends AnyEventRef> =
  E extends EventRef<infer Type, object | void> ? Type : never;

export type PayloadOf<S extends AnyStateRef> =
  S extends StateRef<infer _Name, infer Payload, infer _IsFinal> ? Payload : never;

export type TransitionHandler<
  States extends readonly AnyStateRef[],
  ActorContext,
> = RuntimeTransitionHandler<States, ActorContext>;

export interface EffectEntry<ActorContext> {
  name: string;
  sends?: string[]; // declared event types, for tooling; undefined = not declared
  fn: EffectFn<ActorContext, unknown, InternalEvent, undefined>;
}

type EmitOf<E> = E extends readonly AnyEventRef[] ? CreatedOf<E[number]> : InternalEvent;
type SendList<I extends readonly AnyEventRef[]> = readonly I[number][] | undefined;

export interface BuiltMaps<States extends readonly AnyStateRef[], ActorContext> {
  transitions: Record<string, Record<string, TransitionHandler<States, ActorContext>>>;
  /** Declared `to` state names per `[state][event]`; `Any` keys `m.any()`. Static graph for tooling. */
  targets: Record<string, Record<string, string[]>>;
  effects: Record<string, Array<EffectEntry<ActorContext>>>;
}

type StateInput<S> = S extends AnyStateRef ? { name: S["name"]; payload: PayloadOf<S> } : never;

/** Handler may only return states listed in `to`; no `to` means it can only stay. Returning nothing stays, like `{}`. */
type HandlerFn<
  Current extends AnyStateRef,
  To extends AnyStateRef,
  Outputs extends readonly AnyEventRef[],
  ActorContext,
  E extends AnyEventRef,
> = (
  event: E extends EventRef<infer Type, infer P> ? CreatedOfEvent<Type, P> : never,
  opts: {
    context: Context<ActorContext>;
    actor: AnyActor<ActorContext>;
    state: StateInput<Current>;
  },
) => TransitionResult<To, EventTypeOf<Outputs[number]>, CreatedOf<Outputs[number]>> | void;

interface HandlerOptions<
  Current extends AnyStateRef,
  To extends readonly AnyStateRef[],
  Outputs extends readonly AnyEventRef[],
  ActorContext,
  E extends AnyEventRef,
> {
  to?: To;
  handler: HandlerFn<Current, NoInfer<To[number]>, Outputs, ActorContext, E>;
}

/** What `m.any()` returns (handlers for every state; no effects), and the `.on` of `m.state(s)`. Same event twice on one state: the later handler wins. */
interface AnyStateBuilder<
  Current extends AnyStateRef,
  States extends readonly AnyStateRef[],
  Events extends AnyEventRef,
  Outputs extends readonly AnyEventRef[],
  ActorContext,
> {
  on<E extends Events, const To extends readonly States[number][] = readonly []>(
    event: E,
    options: HandlerOptions<Current, To, Outputs, ActorContext, E>,
  ): this;
}

/** What `m.state(s)` returns. Effects append in link order. */
interface StateBuilder<
  S extends AnyStateRef,
  States extends readonly AnyStateRef[],
  Internal extends readonly AnyEventRef[],
  Events extends AnyEventRef,
  Outputs extends readonly AnyEventRef[],
  ActorContext,
  Time extends Clock | undefined,
> extends AnyStateBuilder<S, States, Events, Outputs, ActorContext> {
  /** `sends`: internal events `fn` may emit; `emit` only accepts those. Omit for untyped `emit`. */
  effect<const E extends SendList<Internal> = undefined>(definition: {
    name: string;
    sends?: E;
    fn: EffectFn<ActorContext, PayloadOf<S>, EmitOf<E>, Time>;
  }): this;
}

export interface ActorBuilder<
  States extends readonly AnyStateRef[],
  Inputs extends readonly AnyEventRef[],
  Internal extends readonly AnyEventRef[],
  Outputs extends readonly AnyEventRef[],
  ActorContext,
  Time extends Clock | undefined = Clock,
> {
  /** One state's handlers and effects: `m.state(s).on(event, { to, handler }).effect({ name, fn })`. */
  state<S extends States[number]>(
    stateRef: S,
  ): StateBuilder<
    S,
    States,
    Internal,
    Inputs[number] | Internal[number],
    readonly [...Outputs, ...Internal],
    ActorContext,
    Time
  >;
  /** Handlers for every state; they run after the current state's own: `m.any().on(event, { to, handler })`. */
  any(): AnyStateBuilder<
    States[number],
    States,
    Inputs[number] | Internal[number],
    readonly [...Outputs, ...Internal],
    ActorContext
  >;
  /** @internal */
  build(): BuiltMaps<States, ActorContext>;
}

type RegisterOptions = { event: AnyEventRef; to?: readonly AnyStateRef[]; handler: unknown };

/** A map from a state or event name, which may be "constructor". `Object.create(null)` is slower to read. */
function nameMap<Value>(): Record<string, Value> {
  return Object.setPrototypeOf({}, null);
}

export function ActorBuilder<
  States extends readonly AnyStateRef[],
  Inputs extends readonly AnyEventRef[],
  Internal extends readonly AnyEventRef[],
  Outputs extends readonly AnyEventRef[],
  ActorContext,
  Time extends Clock | undefined = Clock,
>(): ActorBuilder<States, Inputs, Internal, Outputs, ActorContext, Time> {
  const transitions: BuiltMaps<States, ActorContext>["transitions"] = nameMap();
  const targets: BuiltMaps<States, ActorContext>["targets"] = nameMap();
  const effects: BuiltMaps<States, ActorContext>["effects"] = nameMap();

  function register(stateName: string, options: RegisterOptions): void {
    const eventType = options.event.type;
    transitions[stateName] ??= nameMap();
    targets[stateName] ??= nameMap();
    transitions[stateName][eventType] = parseTransitionHandler(options.handler);
    targets[stateName][eventType] = (options.to ?? []).map((target) => target.name);
  }

  const self: ActorBuilder<States, Inputs, Internal, Outputs, ActorContext, Time> = {
    state(stateRef) {
      return {
        on(event: AnyEventRef, options: Omit<RegisterOptions, "event">) {
          register(stateRef.name, { event, ...options });
          return this;
        },
        effect(definition) {
          (effects[stateRef.name] ??= []).push({
            name: definition.name,
            ...(definition.sends && { sends: definition.sends.map((sent) => sent.type) }),
            fn: parseEffectFn(definition.fn),
          });
          return this;
        },
      };
    },

    any() {
      return {
        on(event: AnyEventRef, options: Omit<RegisterOptions, "event">) {
          register("Any", { event, ...options });
          return this;
        },
      };
    },

    build(): BuiltMaps<States, ActorContext> {
      return { transitions, targets, effects };
    },
  };
  return self;
}

export type SetupFn<
  States extends readonly AnyStateRef[],
  Inputs extends readonly AnyEventRef[],
  Internal extends readonly AnyEventRef[],
  Outputs extends readonly AnyEventRef[],
  ActorContext,
  Time extends Clock | undefined = Clock,
> = (m: ActorBuilder<States, Inputs, Internal, Outputs, ActorContext, Time>) => void;
