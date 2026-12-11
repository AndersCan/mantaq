/* oxlint-disable oxlinter/comments-multiline-jsdoc -- ts-strict-casting requires a rationale line comment directly below each @ts-expect-error, and typescript requires line comments between the directive and the code */
import type { ErrorReason } from "./actor-types.ts";
import { Actor, state, event, Context, StateRef, VirtualClock, machine } from "./index.ts";
import type {
  AnyActor,
  Machine,
  ActorOptions,
  AnyStateRef,
  ErrorInfo,
  ErrorState,
  EventTypeOf,
  InternalEvent,
  PayloadOf,
  TransitionResult,
  Snapshot,
} from "./index.ts";
import { expect, expectTypeOf, test, describe } from "vite-plus/test";

describe("API type safety", () => {
  test("emit to output passes typecheck", () => {
    const idle = state("idle")();
    const clicked = event("CLICKED")<{ x: number }>();
    const pong = event("PONG")();

    const actor = Actor({
      inputs: [clicked],
      outputs: [pong],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(clicked, { handler: () => ({ emit: [pong.create()] }) });
      },
    });

    let received: Array<{ type: string }> = [];
    actor.on("output", {
      fn: (e) => {
        received.push(e);
      },
    });
    actor.send(clicked.create({ x: 3 }));
    expect({ count: received.length, type: received[0]?.type }).toEqual({
      count: 1,
      type: "PONG",
    });
  });

  test("an Any handler handles the event", () => {
    const idle = state("idle")();
    const active = state("active")();
    const triggered = event("TRIGGERED")();

    const actor = Actor({
      inputs: [triggered],
      states: [idle, active],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(triggered, { to: [active], handler: () => ({ state: active }) });
        m.any().on(triggered, { to: [idle], handler: () => ({ state: idle }) });
      },
    });

    actor.send(triggered.create());
    expect(actor.snapshot().path[0]).toBe("active");
  });

  test("final() sets isFinal so the machine completes", () => {
    const pending = state("pending")();
    const done = state("done")().final();

    const complete = event("COMPLETE")();

    const actor = Actor({
      inputs: [complete],
      states: [pending, done],
      initial: pending,
      setup: (m) => {
        m.state(pending).on(complete, { to: [done], handler: () => ({ state: done }) });
      },
    });

    actor.send(complete.create());
    expect(actor.snapshot().done).toBe(true);
  });

  test("handlers treat the context type param correctly", () => {
    const idle = state("idle")();
    const tick = event("TICK")();
    const actor = Actor({
      inputs: [tick],
      states: [idle],
      initial: idle,
      context: { count: 0 },
      setup: (m) => {
        m.state(idle).on(tick, {
          handler: (_e, { context }) => {
            const current = context.get();
            context.set({ ...current, count: current.count + 1 });
            return {};
          },
        });
      },
    });

    actor.send(tick.create());
    expect(actor.context.count).toBe(1);
  });

  test("snapshot context is read-only", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      context: { n: 0 },
      setup: () => {},
    });
    // @ts-expect-error snapshot context is read-only
    // suppressed: assigning through Readonly<C> must not compile
    actor.snapshot().context.n = 1;
  });
});

describe("handler emit typing", () => {
  test("a handler may emit its machine's internal events, not its inputs", () => {
    const begin = event("GO")();
    const chosen = event("CHOSEN")();
    const idle = state("idle")();
    const router = state("router")();
    const actor = Actor({
      inputs: [begin],
      internal: [chosen],
      states: [idle, router],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(begin, {
          to: [router],
          handler: () => ({ state: router, emit: [chosen.create()] }),
        });
        // @ts-expect-error an input is not an internal event, so a handler cannot emit it
        // suppressed: emit accepts outputs and internal events only
        m.state(router).on(chosen, { to: [idle], handler: () => ({ emit: [begin.create()] }) });
      },
    });
    expect(actor.state.name).toBe("idle");
  });
});

describe("handler emit payload typing", () => {
  test("a handler's emit checks an internal event's payload like an effect's emit", () => {
    const begin = event("GO")();
    const chosen = event("CHOSEN")<{ x: number }>();
    const idle = state("idle")();
    const router = state("router")();
    const actor = Actor({
      inputs: [begin],
      internal: [chosen],
      states: [idle, router],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(begin, {
          to: [router],
          handler: () => ({ state: router, emit: [chosen.create({ x: 1 })] }),
        });
        // @ts-expect-error CHOSEN carries { x: number }, so an entry with no payload does not compile
        // suppressed: emit entries are created events, payload required
        m.state(router).on(begin, { handler: () => ({ emit: [{ type: "CHOSEN" }] }) });
        m.state(router).on(chosen, {
          // @ts-expect-error the payload must have the declared shape
          // suppressed: emit entries are created events, payload checked
          handler: () => ({ emit: [{ type: "CHOSEN", payload: { x: "1" } }] }),
        });
      },
    });
    expect(actor.state.name).toBe("idle");
  });
});

describe("type level contract — type = behavior", () => {
  test("send validates its argument against the declared inputs", () => {
    const clicked = event("CLICKED")<{ x: number }>();
    const idle = state("idle")();

    const actor = Actor({
      inputs: [clicked],
      states: [idle],
      initial: idle,
      setup: () => {},
    });

    expectTypeOf<Parameters<typeof actor.send>[0]>().toEqualTypeOf<{
      type: "CLICKED";
      payload: { x: number };
    }>();
    expectTypeOf<ReturnType<typeof clicked.create>>().toEqualTypeOf<{
      type: "CLICKED";
      payload: { x: number };
    }>();
  });

  test("actor.state returns the declared states union", () => {
    const idle = state("idle")();
    const active = state("active")();

    const actor = Actor({
      inputs: [],
      states: [idle, active],
      initial: idle,
      setup: () => {},
    });

    expectTypeOf(actor.state.name).toEqualTypeOf<"idle" | "active" | "__error">();
    expectTypeOf(actor.state).toMatchTypeOf<StateRef<string, unknown, boolean>>();
    expectTypeOf(actor.state.isFinal).toEqualTypeOf<false | true>();
  });

  test("a generic binder passes each actor's own state-name union to render", () => {
    function bind<
      A extends {
        state: { name: string };
        on(event: "change", options: { fn: () => void }): () => void;
        snapshot(): Snapshot<unknown>;
      },
    >(actor: A, render: (name: A["state"]["name"]) => void): () => void {
      const paint = () => render(actor.state.name);
      paint();
      return actor.on("change", { fn: paint });
    }
    const idle = state("idle")();
    const busy = state("busy")();
    const first = Actor({ inputs: [], states: [idle, busy], initial: idle, setup: () => {} });
    const open = state("open")();
    const second = Actor({ inputs: [], states: [open], initial: open, setup: () => {} });

    const seenFirst: string[] = [];
    const stopFirst = bind(first, (name) => {
      expectTypeOf(name).toEqualTypeOf<"idle" | "busy" | "__error">();
      seenFirst.push(name);
    });
    const stopSecond = bind(second, (name) => {
      expectTypeOf(name).toEqualTypeOf<"open" | "__error">();
    });
    expectTypeOf(stopFirst).toEqualTypeOf<() => void>();
    expectTypeOf(stopSecond).toEqualTypeOf<() => void>();
    // @ts-expect-error one actor's state names are not another's
    // suppressed: "busy" is not in the second actor's union
    bind(second, (name: "busy") => name);
    expect(seenFirst[0]).toBe("idle");
  });

  test("snapshot.error keeps its narrowed type on presence", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    const snap = actor.snapshot();
    if (snap.error) {
      expectTypeOf(snap.error).toEqualTypeOf<ErrorInfo>();
      expectTypeOf(snap.error.reason).toEqualTypeOf<ErrorReason>();
      expectTypeOf(snap.error.state).toEqualTypeOf<AnyStateRef>();
      expectTypeOf(snap.error.event).toEqualTypeOf<InternalEvent>();
    } else {
      expectTypeOf(snap.error).toBeUndefined();
    }
  });

  test("the states union adds the error state to actor.state", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    if (actor.state.name === "__error") {
      expectTypeOf(actor.state).toEqualTypeOf<ErrorState>();
    }
  });

  test("handler events keep the declared id and payload end to end", () => {
    const clicked = event("CLICKED")<{ x: number }>();
    const idle = state("idle")();

    Actor({
      inputs: [clicked],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(clicked, {
          handler: (event) => {
            expectTypeOf(event).toEqualTypeOf<{ type: "CLICKED"; payload: { x: number } }>();
            return {};
          },
        });
      },
    });
  });

  test("handlers and effects treat the context type param correctly", () => {
    const idle = state("idle")();
    const tick = event("TICK")();

    const actor = Actor({
      inputs: [tick],
      states: [idle],
      initial: idle,
      context: { count: 0 },
      setup: (m) => {
        m.state(idle)
          .on(tick, {
            handler: (_e, { context }) => {
              expectTypeOf(context).toEqualTypeOf<Context<{ count: number }>>();
              expectTypeOf(context.get()).toEqualTypeOf<{ count: number }>();
              return {};
            },
          })
          .effect({
            name: "readContext",
            fn: ({ context }) => {
              expectTypeOf(context).toEqualTypeOf<Context<{ count: number }>>();
              expectTypeOf(context.get()).toEqualTypeOf<{ count: number }>();
            },
          });
      },
    });

    expectTypeOf(actor.context).toEqualTypeOf<{ count: number }>();
  });

  test("a typed const context flows to actor.context and handlers", () => {
    type Ctx = { user?: string; count: number };
    const idle = state("idle")();
    const tick = event("TICK")();
    const initialContext: Ctx = { count: 0 };

    const actor = Actor({
      inputs: [tick],
      states: [idle],
      initial: idle,
      context: initialContext,
      setup: (m) => {
        m.state(idle).on(tick, {
          handler: (_e, { context }) => {
            expectTypeOf(context.get()).toEqualTypeOf<Ctx>();
            return {};
          },
        });
      },
    });

    expectTypeOf(actor.context).toEqualTypeOf<Ctx>();

    // @ts-expect-error count is required, so the typed const rejects a missing field
    // suppressed: const missing: Ctx = {}; — the annotation catches what `as Ctx` would hide
    const missing: Ctx = {};
    expect(missing).toBeDefined();
  });

  test("state payload is typed through create", () => {
    const ready = state("ready")<{ items: string[] }>();

    const created = ready.create({ items: ["a"] });
    expectTypeOf(created.payload).toEqualTypeOf<{ items: string[] }>();
    expectTypeOf(created.state).toMatchTypeOf<StateRef<"ready", { items: string[] }>>();
  });

  test("effects treat the state's declared payload type correctly", () => {
    const idle = state("idle")();
    const loading = state("loading")<{ url: string }>();

    Actor({
      inputs: [],
      states: [idle, loading],
      initial: idle,
      setup: (m) => {
        m.state(loading).effect({
          name: "readPayload",
          fn: ({ state }) => {
            expectTypeOf(state.payload).toEqualTypeOf<{ url: string }>();
            expectTypeOf(state.payload.url).toBeString();
            // @ts-expect-error payload is the declared shape, not arbitrary keys
            // suppressed: expectTypeOf(state.payload.nope).toBeUnknown(); — payload is the declared shape, not arbitrary keys
            expectTypeOf(state.payload.nope).toBeUnknown();
          },
        });
        m.state(idle)
          // a state without a payload generic keeps payload unknown
          .effect({
            name: "observePayload",
            fn: ({ state }) => {
              expectTypeOf(state.payload).toBeUnknown();
            },
          });
      },
    });
  });

  test("effect sends narrows emit to the declared internal events", () => {
    const idle = state("idle")();
    const charging = state("charging")();
    const ok = event("ok")<{ id: string }>();
    const fail = event("fail")();
    const other = event("other")();
    const go = event("go")();

    const actor = Actor({
      inputs: [go],
      internal: [ok, fail, other],
      states: [idle, charging],
      initial: idle,
      setup: (m) => {
        m.state(charging)
          .effect({
            name: "charge",
            sends: [ok, fail],
            fn: ({ emit }) => {
              emit(ok.create({ id: "1" }));
              emit(fail.create());
              // @ts-expect-error other is not in sends
              // suppressed: emit(other.create()) — other is not declared in sends
              emit(other.create());
            },
          })
          .effect({
            name: "silent",
            sends: [],
            fn: ({ emit }) => {
              // @ts-expect-error an empty sends list allows no emits
              // suppressed: emit(ok.create(...)) — sends: [] declares no events
              emit(ok.create({ id: "1" }));
            },
          });
        m.state(idle)
          .effect({
            name: "undeclared",
            fn: ({ emit }) => {
              emit({ type: "anything" });
            },
          })
          .effect({
            name: "inputNotAllowed",
            // @ts-expect-error sends lists internal events only
            // suppressed: sends: [go] — go is an input, not an internal event
            sends: [go],
            fn: () => undefined,
          });
      },
    });
    expect(actor.options.effects["charging"]?.map((entry) => entry.sends)).toEqual([
      ["ok", "fail"],
      [],
    ]);
    expect(actor.options.effects["idle"]?.[0]?.sends).toBeUndefined();
  });

  test("final() sets isFinal to true at the type level", () => {
    const done = state("done")().final();
    const pending = state("pending")();

    expectTypeOf(done.isFinal).toEqualTypeOf<true>();
    expectTypeOf(pending.isFinal).toEqualTypeOf<false>();
  });

  test("wrong usage fails to compile", () => {
    const clicked = event("CLICKED")<{ x: number }>();
    const idle = state("idle")();

    const actor = Actor({
      inputs: [clicked],
      states: [idle],
      initial: idle,
      setup: () => {},
    });

    // @ts-expect-error send takes an event object, not a bare string id
    // suppressed: actor.send("CLICKED"); — send takes an event object, not a bare string id
    actor.send("CLICKED");
    // @ts-expect-error created event requires the declared payload
    // suppressed: actor.send({ type: "CLICKED" }); — created event requires the declared payload
    actor.send({ type: "CLICKED" });

    const ready = state("ready")<{ items: string[] }>();
    // @ts-expect-error create requires the full payload
    // suppressed: ready.create({}); — create requires the full payload
    ready.create({});
  });

  test("inject, dispose and on('output') keep their types on the actor", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    const off: () => void = actor.on("output", { fn: (_subscriberEvent: InternalEvent) => {} });
    void off;
    function injectSeam(subscriberEvent: InternalEvent) {
      actor.inject(subscriberEvent);
    }
    expectTypeOf(injectSeam).parameters.toEqualTypeOf<[InternalEvent]>();
    function disposeSeam() {
      actor.dispose();
    }
    expectTypeOf(disposeSeam).toBeFunction();
  });
});

describe("transition contract — type = behavior", () => {
  test("transition target and emit id must be declared", () => {
    const idle = state("idle")();
    const active = state("active")();
    const alien = state("alien")();
    const clicked = event("CLICKED")();
    const other = event("OTHER")();

    Actor({
      inputs: [clicked, other],
      states: [idle, active],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(clicked, { to: [active], handler: () => ({ state: active }) });
        // @ts-expect-error transition target must be a declared state
        // suppressed: m.state(idle).on(other, { to: [alien], handler: () => ({ state: alien }) }); — transition target must be a declared state
        m.state(idle).on(other, { to: [alien], handler: () => ({ state: alien }) });
      },
    });

    Actor({
      inputs: [clicked],
      states: [idle],
      initial: idle,
      setup: (m) => {
        // @ts-expect-error emit id must be a declared output
        // suppressed: m.state(idle).on(clicked, { handler: () => ({ emit: [{ type: "UNDE — emit id must be a declared output
        m.state(idle).on(clicked, { handler: () => ({ emit: [{ type: "UNDECLARED_OUT" }] }) });
      },
    });
  });

  test("handler may only return states listed in to", () => {
    const idle = state("idle")();
    const active = state("active")();
    const done = state("done")().final();
    const clicked = event("CLICKED")();
    const other = event("OTHER")();

    const actor = Actor({
      inputs: [clicked, other],
      states: [idle, active, done],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(clicked, {
          to: [active, done],
          handler: () => (Number("1") > 0 ? { state: active } : { state: done }),
        });
        m.state(active)
          .on(clicked, { to: [done], handler: () => ({}) })
          .on(other, {
            to: [idle],
            // @ts-expect-error returned state must be listed in `to`
            // suppressed: handler: () => ({ state: done }) — returned state must be listed in `to`
            handler: () => ({ state: done }),
          });
        // @ts-expect-error without `to` the handler can only stay
        // suppressed: m.any().on(other, { handler: () => ({ state: idle }) }) — without `to` the handler can only stay
        m.any().on(other, { handler: () => ({ state: idle }) });
      },
    });
    expect(actor.options.targets).toEqual({
      idle: { CLICKED: ["active", "done"] },
      active: { CLICKED: ["done"], OTHER: ["idle"] },
      Any: { OTHER: [] },
    });
  });

  test("declared output carries through emit", () => {
    const idle = state("idle")();
    const clicked = event("CLICKED")<{ x: number }>();
    const pong = event("PONG")<{ n: number }>();

    Actor({
      inputs: [clicked],
      outputs: [pong],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(clicked, { handler: () => ({ emit: [pong.create({ n: 1 })] }) });
      },
    });
  });

  test("emit entries may carry a payload", () => {
    const idle = state("idle")();
    const clicked = event("CLICKED")();
    const pong = event("PONG")<{ n: number }>();

    Actor({
      inputs: [clicked],
      outputs: [pong],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(clicked, {
          handler: () => ({ emit: [{ type: "PONG", payload: { n: 1 } }] }),
        });
      },
    });
  });
});

describe("public type surface — nameable helper types", () => {
  test("imports resolve for new public types", () => {
    const idle = state("idle")();
    const clicked = event("CLICKED")<{ x: number }>();

    Actor({
      inputs: [clicked],
      states: [idle],
      initial: idle,
      setup: () => {
        const result: TransitionResult<typeof idle, "PONG"> = {
          state: idle,
          emit: [{ type: "PONG" }],
        };
        void result;
        function handler(): TransitionResult<typeof idle, "PONG"> {
          return {};
        }
        void handler;
        const opts: ActorOptions<[typeof idle], [typeof clicked], [], [], { n: number }> = {
          inputs: [clicked],
          states: [idle],
          initial: idle,
          context: { n: 1 },
          setup: (b) => void b,
        };
        void opts;
      },
    });

    type P = PayloadOf<typeof idle>;
    expectTypeOf<P>().toEqualTypeOf<unknown>();
    type E = EventTypeOf<typeof clicked>;
    expectTypeOf<E>().toEqualTypeOf<"CLICKED">();
  });

  test("on('done') callbacks reject arguments at the type level", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    actor.on("done", { fn: () => {} });
    // @ts-expect-error done callbacks receive no arguments — (snapshot, prev) is a change callback
    // eslint-disable-next-line oxlinter/function-max-two-params
    actor.on("done", { fn: (_snap, _prev) => {} });
  });

  test("the on('transition') callback handles TransitionInfo", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    actor.on("transition", {
      fn: (info) => {
        expectTypeOf(info.event).toEqualTypeOf<InternalEvent>();
        expectTypeOf(info.from).toBeString();
        expectTypeOf(info.to).toBeString();
        expectTypeOf(info.transitioned).toBeBoolean();
        expectTypeOf(info.effects).toEqualTypeOf<string[]>();
      },
    });
  });

  test("the on('error') callback handles ErrorInfo", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    actor.on("error", {
      fn: (info) => {
        expectTypeOf(info).toEqualTypeOf<ErrorInfo>();
        expectTypeOf(info.error).toBeUnknown();
        expectTypeOf(info.state).toEqualTypeOf<AnyStateRef>();
        expectTypeOf(info.context).toBeUnknown();
        expectTypeOf(info.event).toEqualTypeOf<InternalEvent>();
        expectTypeOf(info.reason).toEqualTypeOf<ErrorReason>();
      },
    });
    const unsub: () => void = actor.on("error", { fn: () => {} });
    expectTypeOf(unsub).toBeFunction();
    // @ts-expect-error error callbacks receive a single ErrorInfo — (snap, prev) is a change callback
    // eslint-disable-next-line oxlinter/function-max-two-params
    actor.on("error", { fn: (_snap, _prev) => {} });
    function badTag(): () => void {
      // @ts-expect-error the event tag is not free-form
      // suppressed: actor.on("nope", ...) — "nope" is not a declared subscriber event
      return actor.on("nope", () => {});
    }
    expectTypeOf(badTag).toBeFunction();
  });

  test("tests validate the snapshot payload as optional", () => {
    const idle = state("idle")();
    const actor = Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    const snap = actor.snapshot();
    expectTypeOf(snap.payload).toEqualTypeOf<unknown>();
  });
});
/* oxlint-enable oxlinter/comments-multiline-jsdoc */

describe("handler state typing", () => {
  test("state.payload in on(s) is the payload of s", () => {
    const pending = state("pending")<{ id: string }>();
    const idle = state("idle")();
    const go = event("GO")();

    Actor({
      inputs: [go],
      states: [pending, idle],
      initial: idle,
      setup: (m) => {
        m.state(pending).on(go, {
          handler: (_e, { state }) => {
            expectTypeOf(state.name).toEqualTypeOf<"pending">();
            expectTypeOf(state.payload).toEqualTypeOf<PayloadOf<typeof pending>>();
            return {};
          },
        });
      },
    });
  });

  test("a payload-less state payload is not assignable to another state's payload", () => {
    const pending = state("pending")<{ id: string }>();
    const idle = state("idle")();
    const go = event("GO")();

    Actor({
      inputs: [go],
      states: [pending, idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(go, {
          to: [pending],
          // @ts-expect-error idle carries no payload, so it cannot build pending
          handler: (_e, { state }) => ({ state: pending.create(state.payload) }),
        });
      },
    });
  });

  test("onAny state is a union narrowed by name", () => {
    const pending = state("pending")<{ id: string }>();
    const idle = state("idle")();
    const go = event("GO")();

    Actor({
      inputs: [go],
      states: [pending, idle],
      initial: idle,
      setup: (m) => {
        m.any().on(go, {
          handler: (_e, { state }) => {
            if (state.name === "pending") {
              expectTypeOf(state.payload).toEqualTypeOf<{ id: string }>();
            }
            return {};
          },
        });
      },
    });
  });

  test("a handler may return nothing", () => {
    const locked = state("locked")();
    const unlocked = state("unlocked")();
    const enter = event("ENTER")<{ code: string }>();
    Actor({
      inputs: [enter],
      states: [locked, unlocked],
      initial: locked,
      setup: (m) => {
        m.state(locked)
          .on(enter, {
            to: [unlocked],
            handler: (e) => {
              if (e.payload.code === "1234") return { state: unlocked };
            },
          })
          .on(enter, { handler: () => {} })
          .on(enter, {
            to: [unlocked],
            handler: (e) => {
              if (e.payload.code === "1234") return { state: unlocked };
              return;
            },
          })
          .on(enter, {
            to: [unlocked],
            handler: (e) => (e.payload.code === "1234" ? { state: unlocked } : undefined),
          });
      },
    });
  });
});

describe("type level contract — machine", () => {
  const idle = state("idle")();
  const plain = machine("plain", {
    create: () => ({
      actor: Actor({
        inputs: [],
        states: [idle],
        initial: idle,
        context: { n: 1 },
        setup: () => {},
      }),
    }),
  });

  test("keeps the id literal and the exact actor type", () => {
    expectTypeOf(plain.id).toEqualTypeOf<"plain">();
    expectTypeOf(plain.create().actor.context.n).toEqualTypeOf<number>();
  });

  test("create must return { actor }: a bare actor is a type error", () => {
    const bare = machine("bare", {
      // @ts-expect-error create returns a bare actor, not { actor, ...extras }
      create: () => Actor({ inputs: [], states: [idle], initial: idle, setup: () => {} }),
    });
    expect(bare.id).toBe("bare");
  });

  test("machines with different contexts share Machine[]", () => {
    const other = machine("other", {
      create: () => ({
        actor: Actor({
          inputs: [],
          states: [idle],
          initial: idle,
          context: { s: "" },
          setup: () => {},
        }),
      }),
    });
    const all: Machine[] = [plain, other];
    expect(all.length).toBe(2);
  });

  test("a create option without a default is rejected", () => {
    // @ts-expect-error every create option except clock needs a default
    // suppressed: a required port would stop tools from building the machine
    machine("needs-port", {
      create: ({ port }: { port: string }) => ({
        actor: Actor({
          inputs: [],
          states: [idle],
          initial: idle,
          context: { port },
          setup: () => {},
        }),
      }),
    });
  });

  test("an unknown option is rejected", () => {
    // @ts-expect-error nope is not a create option
    // suppressed: create accepts only its declared options
    plain.create({ nope: 1 });
  });
});

describe("time only when given", () => {
  const idle = state("idle")();
  const tick = event("tick")();

  test("an effect that uses the clock compiles when the actor has one", () => {
    const clock = VirtualClock();
    const actor = Actor({
      clock,
      inputs: [],
      internal: [tick],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).effect({ name: "wait", fn: (input) => void input.clock.now() });
      },
    });
    expectTypeOf(actor.clock).toEqualTypeOf<typeof clock>();
  });

  test("an effect that uses the clock does not compile when the actor has none", () => {
    Actor({
      inputs: [],
      internal: [tick],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).effect({
          name: "wait",
          // @ts-expect-error Property 'clock' does not exist: no clock was given
          // suppressed: the compile error is the contract
          fn: (input) => void input.clock.now(),
        });
      },
    });
  });

  test("an effect that does not use time compiles without a clock, and the actor has none", () => {
    const actor = Actor({
      inputs: [],
      internal: [tick],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).effect({ name: "quiet", fn: ({ context }) => void context.get() });
      },
    });
    expectTypeOf(actor.clock).toEqualTypeOf<undefined>();
    expect(actor.clock).toBeUndefined();
  });

  test("an actor without a clock is accepted wherever any actor is", () => {
    const actor = Actor({ inputs: [], states: [idle], initial: idle, setup: () => {} });
    const any: AnyActor = actor;
    expect(any.clock).toBeUndefined();
  });

  test("a machine whose create is not given a clock to Actor has no clock effects", () => {
    const quiet = machine("quiet", {
      create: () => ({
        actor: Actor({ inputs: [], states: [idle], initial: idle, setup: () => {} }),
      }),
    });
    expect(quiet.create().actor.clock).toBeUndefined();
  });

  test("a machine passes the clock create receives to its actor", () => {
    const clock = VirtualClock();
    const timed = machine("timed", {
      create: ({ clock: given }) => ({
        actor: Actor({
          clock: given,
          inputs: [],
          internal: [tick],
          states: [idle],
          initial: idle,
          setup: (m) => {
            m.state(idle).effect({ name: "wait", fn: (input) => void input.clock.now() });
          },
        }),
      }),
    });
    expect(timed.create({ clock }).actor.clock).toBe(clock);
  });

  test("a timer on the given clock moves the actor when the clock advances", () => {
    const clock = VirtualClock();
    const waiting = state("waiting")();
    const done = state("done")();
    const fired = event("fired")();
    const actor = Actor({
      clock,
      inputs: [],
      internal: [fired],
      states: [waiting, done],
      initial: waiting,
      setup: (m) => {
        m.state(waiting)
          .on(fired, { to: [done], handler: () => ({ state: done }) })
          .effect({
            name: "wait",
            sends: [fired],
            fn: (input) => {
              input.clock.setTimeout(100, { cb: () => input.emit(fired.create()) });
            },
          });
      },
    });
    clock.advance(100);
    expect(actor.state.name).toBe("done");
  });

  test("an effect of an actor without a clock gets an input with no clock key", () => {
    const keys: string[] = [];
    Actor({
      inputs: [],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).effect({
          name: "look",
          fn: (input) => void keys.push(...Object.keys(input)),
        });
      },
    });
    expect(keys).not.toContain("clock");
    expect(keys).toContain("signal");
  });

  test("the chain rejects the old forms and the misuses the probe lists at compile time", () => {
    // Never called: the old calls would throw at run time, so this only checks the types.
    function build() {
      const parked = state("parked")();
      const working = state("working")<{ n: number }>();
      const advance = event("advance")<{ k: string }>();
      const halt = event("halt")();
      const finished = event("finished")();
      return Actor({
        states: [parked, working],
        inputs: [advance, halt],
        internal: [finished],
        initial: parked,
        setup: (m) => {
          m.state(parked).on(halt, {
            to: [parked],
            // @ts-expect-error state not in to
            handler: () => ({ state: working.create({ n: 1 }) }),
          });
          // @ts-expect-error no effect on any
          m.any().effect({ name: "x", fn: () => {} });
          m.state(working).effect({
            name: "y",
            sends: [finished],
            fn: ({ emit }) => {
              // @ts-expect-error emit limited by sends
              emit(advance.create({ k: "" }));
            },
          });
          // @ts-expect-error unknown event
          m.state(parked).on(event("zz")(), { handler: () => {} });
          expectTypeOf(m).not.toHaveProperty("on");
          expectTypeOf(m).not.toHaveProperty("onAny");
          expectTypeOf(m).not.toHaveProperty("effect");
        },
      });
    }
    expectTypeOf(build).toBeFunction();
  });
});

describe("handler emit typing, any and other machines", () => {
  test("an m.any() handler may emit its machine's internal events", () => {
    const begin = event("GO")();
    const chosen = event("CHOSEN")();
    const idle = state("idle")();
    const router = state("router")();
    const actor = Actor({
      inputs: [begin],
      internal: [chosen],
      states: [idle, router],
      initial: idle,
      setup: (m) => {
        m.any().on(begin, {
          to: [router],
          handler: () => ({ state: router, emit: [chosen.create()] }),
        });
        m.state(router).on(chosen, { to: [], handler: () => ({}) });
      },
    });
    actor.send(begin.create());
    expect(actor.state.name).toBe("router");
  });

  test("a handler cannot emit another machine's internal event", () => {
    const begin = event("GO")();
    const chosen = event("CHOSEN")();
    const elsewhere = event("ELSEWHERE")();
    const idle = state("idle")();
    const actor = Actor({
      inputs: [begin],
      internal: [chosen],
      states: [idle],
      initial: idle,
      setup: (m) => {
        // @ts-expect-error ELSEWHERE belongs to another machine
        // suppressed: emit accepts this machine's outputs and internal events only
        m.state(idle).on(begin, { to: [], handler: () => ({ emit: [elsewhere.create()] }) });
        // @ts-expect-error ELSEWHERE belongs to another machine
        // suppressed: emit accepts this machine's outputs and internal events only
        m.any().on(begin, { to: [], handler: () => ({ emit: [elsewhere.create()] }) });
      },
    });
    expect(actor.state.name).toBe("idle");
  });
});
