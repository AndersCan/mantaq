import { Actor, state, event, VirtualClock } from "./index.ts";
import { expect, test, describe } from "vite-plus/test";

describe("Actor.settled", () => {
  test("settled resolves only after async effects spawned by other effects", async () => {
    const idle = state("idle")();
    const a = state("a")();
    const b = state("b")();
    const trigger = event("GO")();
    const next = event("NEXT")();
    const clock = VirtualClock();
    let bEffectRan = false;

    const actor = Actor({
      clock,
      inputs: [trigger],
      internal: [next],
      states: [idle, a, b],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(trigger, { to: [a], handler: () => ({ state: a }) });
        m.state(a)
          .effect({
            name: "chainToNext",
            fn: ({ emit }) => Promise.resolve().then(() => emit(next.create())),
          })
          .on(next, { to: [b], handler: () => ({ state: b }) });
        m.state(b).effect({
          name: "flagArrival",
          fn: () =>
            Promise.resolve().then(() => {
              bEffectRan = true;
            }),
        });
      },
    });

    actor.send(trigger.create());
    await actor.settled();
    expect(bEffectRan).toBe(true);
    expect(actor.state.name).toBe("b");
  });

  test("settled resolves when the state is left while its effect never answers", async () => {
    const idle = state("idle")();
    const loading = state("loading")();
    const loaded = state("loaded")();
    const go = event("GO")();
    const done = event("DONE")();

    const actor = Actor({
      clock: VirtualClock(),
      inputs: [go],
      internal: [done],
      states: [idle, loading, loaded],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(go, { to: [loading], handler: () => ({ state: loading }) });
        m.state(loading)
          .effect({
            name: "neverAnswers",
            sends: [done],
            fn: () => new Promise<void>(() => {}),
          })
          .on(done, { to: [loaded], handler: () => ({ state: loaded }) });
      },
    });

    actor.send(go.create());
    actor.inject(done.create());
    const result = await Promise.race([
      actor.settled().then(() => "settled"),
      new Promise<string>((resolve) => setTimeout(() => resolve("hung"), 200)),
    ]);
    expect({ result, state: actor.state.name }).toEqual({ result: "settled", state: "loaded" });
  });
});

describe("Actor dispatch resolution", () => {
  test("the machine treats the state handler as higher priority than the Any handler for the same event", () => {
    const idle = state("idle")();
    const active = state("active")();
    const trigger = event("GO")();
    let anyRuns = 0;

    const actor = Actor({
      inputs: [trigger],
      states: [idle, active],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(trigger, { to: [active], handler: () => ({ state: active }) });
        m.any().on(trigger, {
          to: [idle],
          handler: () => {
            anyRuns++;
            return { state: idle };
          },
        });
      },
    });

    actor.send(trigger.create());
    expect(actor.snapshot().path[0]).toBe("active");
    expect(anyRuns).toBe(1);
  });

  test("the actor ignores sends once in a final state", () => {
    const pending = state("pending")();
    const done = state("done")().final();
    const finish = event("FINISH")();

    const actor = Actor({
      inputs: [finish],
      states: [pending, done],
      initial: pending,
      setup: (m) => {
        m.state(pending).on(finish, { to: [done], handler: () => ({ state: done }) });
      },
    });

    let doneCalls = 0;
    actor.on("done", { fn: () => doneCalls++ });
    actor.send(finish.create());
    actor.send(finish.create());
    expect(actor.snapshot().done).toBe(true);
    expect(doneCalls).toBe(1);
  });
});

describe("Actor effects", () => {
  test("the actor calls initial state effects at construction", () => {
    const idle = state("idle")();
    const done = state("done")().final();
    const tick = event("TICK")();
    const clock = VirtualClock();
    let effectRuns = 0;
    const actor = Actor({
      clock,
      inputs: [],
      internal: [tick],
      states: [idle, done],
      initial: idle,
      setup: (m) => {
        m.state(idle)
          .effect({
            name: "tickOnInit",
            fn: ({ event, emit }) => {
              effectRuns++;
              expect(event.type).toBe("__init");
              emit(tick.create());
            },
          })
          .on(tick, { to: [done], handler: () => ({ state: done }) });
      },
    });
    const doneSnap = actor.snapshot();
    expect({ runs: effectRuns, state: doneSnap.path[0], done: doneSnap.done }).toEqual({
      runs: 1,
      state: "done",
      done: true,
    });
  });

  test("initial state effects set timers deterministically", () => {
    const idle = state("idle")();
    const done = state("done")().final();
    const tick = event("TICK")();
    const clock = VirtualClock();
    const actor = Actor({
      clock,
      inputs: [],
      internal: [tick],
      states: [idle, done],
      initial: idle,
      setup: (m) => {
        m.state(idle)
          .effect({
            name: "armTickTimer",
            fn: ({ emit }) => {
              clock.setTimeout(500, {
                cb: () => emit(tick.create()),
                signal: new AbortController().signal,
              });
            },
          })
          .on(tick, { to: [done], handler: () => ({ state: done }) });
      },
    });
    const statesAt = [actor.snapshot().path[0]];
    clock.advance(499);
    statesAt.push(actor.snapshot().path[0]);
    clock.advance(1);
    statesAt.push(actor.snapshot().path[0]);
    expect(statesAt).toEqual(["idle", "idle", "done"]);
    expect({ pending: clock.hasPending() }).toEqual({ pending: false });
  });

  test("effects and timers run without global AbortController, AbortSignal or EventTarget", () => {
    const names = ["AbortController", "AbortSignal", "EventTarget"] as const;
    const g = globalThis as unknown as Record<string, unknown>;
    const saved = names.map((name) => [name, g[name]] as const);
    for (const name of names) delete g[name];
    try {
      const idle = state("idle")();
      const done = state("done")().final();
      const tick = event("TICK")();
      const clock = VirtualClock();
      const actor = Actor({
        clock,
        inputs: [],
        internal: [tick],
        states: [idle, done],
        initial: idle,
        setup: (m) => {
          m.state(idle)
            .effect({
              name: "armTickTimer",
              fn: ({ emit, signal }) => {
                clock.setTimeout(500, { cb: () => emit(tick.create()), signal });
              },
            })
            .on(tick, { to: [done], handler: () => ({ state: done }) });
        },
      });
      clock.advance(500);
      expect(actor.snapshot().path[0]).toBe("done");
    } finally {
      for (const [name, value] of saved) g[name] = value;
    }
  });

  test("the actor calls effects on final state entry", () => {
    const pending = state("pending")();
    const done = state("done")().final();
    const finish = event("FINISH")();
    let finalEffectRuns = 0;
    const actor = Actor({
      inputs: [finish],
      states: [pending, done],
      initial: pending,
      setup: (m) => {
        m.state(pending).on(finish, { to: [done], handler: () => ({ state: done }) });
        m.state(done).effect({
          name: "countFinalEntry",
          fn: () => {
            finalEffectRuns++;
          },
        });
      },
    });
    actor.send(finish.create());
    expect(finalEffectRuns).toBe(1);
    expect(actor.snapshot().done).toBe(true);
  });

  test("final state effects can emit outputs to a parent", () => {
    const childIdle = state("cidle")();
    const childDone = state("cdone")().final();
    const childGo = event("CGO")();
    const childOut = event("COUT")();
    const parentIdle = state("pidle")();
    const parentActive = state("pactive")();

    const child = Actor({
      inputs: [childGo],
      outputs: [childOut],
      states: [childIdle, childDone],
      initial: childIdle,
      setup: (m) => {
        m.state(childIdle).on(childGo, { to: [childDone], handler: () => ({ state: childDone }) });
        m.state(childDone).effect({
          name: "emitChildOut",
          fn: ({ emit }) => emit(childOut.create()),
        });
      },
    });

    const parent = Actor({
      inputs: [childOut],
      states: [parentIdle, parentActive],
      initial: parentIdle,
      regions: { child },
      setup: (m) => {
        m.state(parentIdle).on(childOut, {
          to: [parentActive],
          handler: () => ({ state: parentActive }),
        });
      },
    });

    child.send(childGo.create());
    expect({ childDone: child.snapshot().done, parentState: parent.snapshot().path[0] }).toEqual({
      childDone: true,
      parentState: "pactive",
    });
  });

  test("a transition removes the running effect via its abort signal", () => {
    const idle = state("idle")();
    const running = state("running")();
    const trigger = event("GO")();
    const stop = event("STOP")();
    let effectSignal: AbortSignal | undefined;

    const actor = Actor({
      inputs: [trigger, stop],
      states: [idle, running],
      initial: idle,
      setup: (m) => {
        m.state(running)
          .effect({
            name: "captureSignal",
            fn: ({ signal }) => {
              effectSignal = signal;
            },
          })
          .on(stop, { to: [idle], handler: () => ({ state: idle }) });
        m.state(idle).on(trigger, { to: [running], handler: () => ({ state: running }) });
      },
    });

    actor.send(trigger.create());
    const abortedBefore = effectSignal?.aborted;
    actor.send(stop.create());
    expect([abortedBefore, effectSignal?.aborted]).toEqual([false, true]);
  });

  test("runEffects calls effects with the state payload", () => {
    const idle = state("idle")();
    const running = state("running")<{ url: string }>();
    const trigger = event("GO")();
    let payload: unknown;

    const actor = Actor({
      inputs: [trigger],
      states: [idle, running],
      initial: idle,
      setup: (m) => {
        m.state(running).effect({
          name: "capturePayload",
          fn: ({ state }) => {
            payload = state.payload;
          },
        });
        m.state(idle).on(trigger, {
          to: [running],
          handler: () => ({ state: running.create({ url: "https://x" }) }),
        });
      },
    });

    actor.send(trigger.create());
    expect(payload).toEqual({ url: "https://x" });
  });
});

describe("Actor regions", () => {
  test("dispose() calls dispose on region child actors", () => {
    const childClock = VirtualClock();
    const cIdle = state("cidle")();
    const parentIdle = state("pidle")();

    const child = Actor({
      inputs: [],
      states: [cIdle],
      initial: cIdle,
      clock: childClock,
      setup: (m) => {
        m.state(cIdle).effect({
          name: "startHeartbeat",
          fn: (input) => {
            input.clock.setInterval(10, { signal: input.signal, cb: () => {} });
          },
        });
      },
    });

    const parent = Actor({
      inputs: [],
      states: [parentIdle],
      initial: parentIdle,
      regions: { child },
      setup: () => {},
    });

    expect(childClock.hasPending()).toBe(true);

    parent.dispose();

    expect(childClock.hasPending()).toBe(false);
    const wideChild: { send(event: { type: string; payload?: unknown }): void } = child;
    wideChild.send({ type: cIdle.name });
    expect(child.snapshot().path[0]).toBe("cidle");
  });
});

describe("Actor context change detection", () => {
  test("context.set without a transition emits change", () => {
    const idle = state("idle")();
    const reset = event("RESET_PROGRESS")();
    const actor = Actor({
      inputs: [reset],
      states: [idle],
      initial: idle,
      context: { progress: 1 },
      setup: (m) => {
        m.state(idle).on(reset, {
          handler: (_e, { context }) => {
            context.set({ progress: 0 });
            return {};
          },
        });
      },
    });
    const seen: number[] = [];
    actor.on("change", { fn: (snap) => seen.push(snap.context.progress) });
    actor.send(reset.create());
    expect(seen).toEqual([1, 0]);
  });

  test("subscribers treat the prev snapshot as discriminating state vs context changes", () => {
    const idle = state("idle")();
    const active = state("active")();
    const trigger = event("GO")();
    const tick = event("TICK")();
    const actor = Actor({
      inputs: [trigger, tick],
      states: [idle, active],
      initial: idle,
      context: { n: 0 },
      setup: (m) => {
        m.state(idle).on(trigger, { to: [active], handler: () => ({ state: active }) });
        m.any().on(tick, {
          handler: (_e, { context }) => {
            context.set({ n: 5 });
            return {};
          },
        });
      },
    });
    const kinds: string[] = [];
    actor.on("change", {
      fn: (...changeInfo) => {
        const [snap, prev] = changeInfo;
        const stateChanged = snap.path[0] !== prev.path[0];
        const contextChanged = snap.context !== prev.context;
        kinds.push(`${stateChanged ? "state" : ""}${contextChanged ? "context" : ""}`);
      },
    });
    actor.send(trigger.create());
    actor.send(tick.create());
    // kinds[0] is the subscribe ping: current vs current.
    expect(kinds).toEqual(["", "state", "context"]);
  });

  test("unchanged snapshots keep the same context identity (#226)", () => {
    const idle = state("idle")();
    const active = state("active")();
    const trigger = event("GO")();
    const tick = event("TICK")();
    const actor = Actor({
      inputs: [trigger, tick],
      states: [idle, active],
      initial: idle,
      context: { n: 0 },
      setup: (m) => {
        m.state(idle).on(trigger, { to: [active], handler: () => ({ state: active }) });
        m.any().on(tick, {
          handler: (_e, { context }) => {
            context.set({ n: 5 });
            return {};
          },
        });
      },
    });
    const a = actor.snapshot().context;
    actor.send(trigger.create()); // state change only
    const b = actor.snapshot().context;
    /**
     * unchanged context keeps the same reference
     * context change
     */
    expect(b).toBe(a);
    actor.send(tick.create());
    const c = actor.snapshot().context;
    expect(c).not.toBe(b); // changed context gets a new reference
  });

  test("set plus transition in one handler emits a single coalesced change", () => {
    const idle = state("idle")();
    const active = state("active")();
    const trigger = event("GO")();
    const actor = Actor({
      inputs: [trigger],
      states: [idle, active],
      initial: idle,
      context: { n: 0 },
      setup: (m) => {
        m.state(idle).on(trigger, {
          to: [active],
          handler: (_e, { context }) => {
            const current = context.get();
            context.set({ ...current, n: 1 });
            return { state: active };
          },
        });
      },
    });
    let calls = 0;
    actor.on("change", { fn: () => calls++ });
    actor.send(trigger.create());
    expect(calls).toBe(2); // subscribe ping + one end-of-dispatch emit
  });

  test("snapshot().context returns the current context reference", () => {
    const idle = state("idle")();
    const tick = event("TICK")();
    const actor = Actor({
      inputs: [tick],
      states: [idle],
      initial: idle,
      context: { n: 1 },
      setup: (m) => {
        m.state(idle).on(tick, {
          handler: (_e, { context }) => {
            const current = context.get();
            context.set({ ...current, n: 2 });
            return {};
          },
        });
      },
    });
    const contextsAfterSends = [actor.snapshot().context];
    actor.send(tick.create());
    contextsAfterSends.push(actor.snapshot().context);
    expect(contextsAfterSends).toEqual([{ n: 1 }, { n: 2 }]);
  });

  test("set with the same reference after in-place mutation emits change", () => {
    interface Progress {
      progress: number;
    }
    function makeProgress(): Progress {
      return { progress: 1 };
    }
    const idle = state("idle")();
    const tick = event("TICK")();
    const actor = Actor({
      inputs: [tick],
      states: [idle],
      initial: idle,
      context: makeProgress(),
      setup: (m) => {
        m.state(idle).on(tick, {
          handler: (_e, { context }) => {
            const current = context.get();
            current.progress += 1;
            context.set(current); // same reference — the write itself is the signal
            return {};
          },
        });
      },
    });
    const seen: number[] = [];
    actor.on("change", { fn: (snapshotInfo) => seen.push(snapshotInfo.context.progress) });
    actor.send(tick.create());
    expect(seen).toEqual([1, 2]);
  });
});

describe("Actor payload normalization", () => {
  test("the machine treats a payload-less event as an empty payload for payload-reading handlers", () => {
    const idle = state("idle")();
    const update = event("UPDATE")<{ codeSize: number }>();
    const actor = Actor({
      inputs: [update],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(update, {
          handler: (e) => {
            void e.payload.codeSize;
            return {};
          },
        });
      },
    });
    const wide: { send(event: { type: string; payload?: unknown }): void } = actor;
    wide.send({ type: "UPDATE" });
    expect({ error: actor.snapshot().error, state: actor.state.name }).toEqual({
      error: undefined,
      state: "idle",
    });
  });

  test("the snapshot keeps the payload when present", () => {
    const idle = state("idle")();
    const update = event("UPDATE")<{ codeSize: number }>();
    let seen: unknown;
    const actor = Actor({
      inputs: [update],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(update, {
          handler: (e) => {
            seen = e.payload;
            return {};
          },
        });
      },
    });
    actor.send(update.create({ codeSize: 3 }));
    expect(seen).toEqual({ codeSize: 3 });
  });

  test("a null payload reaches the handler as null", () => {
    const idle = state("idle")();
    const startEvent = event("GO")<{ n: number }>();
    let seen: unknown = "unset";
    const actor = Actor({
      inputs: [startEvent],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(startEvent, {
          handler: (e) => {
            seen = e.payload;
            return {};
          },
        });
      },
    });
    actor.send({ type: "GO", payload: null } as never);
    expect(seen).toBeNull();
  });
});

describe("Actor snapshot payload", () => {
  test("the snapshot returns the payload of the current state", () => {
    const idle = state("idle")();
    const ready = state("ready")<{ items: string[] }>();
    const trigger = event("GO")();
    const actor = Actor({
      inputs: [trigger],
      states: [idle, ready],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(trigger, {
          to: [ready],
          handler: () => ({ state: ready.create({ items: ["a"] }) }),
        });
      },
    });
    const payloadBefore = actor.snapshot().payload;
    actor.send(trigger.create());
    expect([payloadBefore, actor.snapshot().payload]).toEqual([undefined, { items: ["a"] }]);
  });

  test("the snapshot returns an initial payload from the start", () => {
    const ready = state("ready")<{ items: string[] }>();
    const actor = Actor({
      inputs: [],
      states: [ready],
      initial: ready.create({ items: ["a"] }),
      setup: () => {},
    });
    const initialSnap = actor.snapshot();
    expect({ state: initialSnap.path[0], payload: initialSnap.payload }).toEqual({
      state: "ready",
      payload: { items: ["a"] },
    });
  });

  test("a state entered without a payload returns no snapshot payload", () => {
    const idle = state("idle")();
    const ready = state("ready")<{ items: string[] } | undefined>();
    const trigger = event("GO")();
    const actor = Actor({
      inputs: [trigger],
      states: [idle, ready],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(trigger, { to: [ready], handler: () => ({ state: ready }) });
      },
    });
    actor.send(trigger.create());
    const noPayloadSnap = actor.snapshot();
    expect({ state: noPayloadSnap.path[0], payload: noPayloadSnap.payload }).toEqual({
      state: "ready",
      payload: undefined,
    });
  });
});

describe("Actor transition observability", () => {
  test("the transition hook emits self-transitions as transitioned", () => {
    const home = state("home")();
    const reset = event("RESET")();
    const actor = Actor({
      inputs: [reset],
      states: [home],
      initial: home,
      setup: (m) => {
        m.state(home).on(reset, { to: [home], handler: () => ({ state: home }) });
      },
    });
    const seen: Array<{ from: string; to: string; transitioned: boolean }> = [];
    actor.on("transition", {
      fn: (info) => seen.push({ from: info.from, to: info.to, transitioned: info.transitioned }),
    });
    actor.send(reset.create());
    expect(seen).toEqual([{ from: "home", to: "home", transitioned: true }]);
  });

  test("the transition hook emits no-op handlers as not transitioned", () => {
    const idle = state("idle")();
    const tick = event("TICK")();
    const actor = Actor({
      inputs: [tick],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.any().on(tick, { handler: () => ({}) });
      },
    });
    const seen: Array<{ from: string; to: string; transitioned: boolean }> = [];
    actor.on("transition", {
      fn: (info) => seen.push({ from: info.from, to: info.to, transitioned: info.transitioned }),
    });
    actor.send(tick.create());
    expect(seen).toEqual([{ from: "idle", to: "idle", transitioned: false }]);
  });

  test("the transition hook emits an onAny handler transition", () => {
    const idle = state("idle")();
    const active = state("active")();
    const trigger = event("GO")();
    const actor = Actor({
      inputs: [trigger],
      states: [idle, active],
      initial: idle,
      setup: (m) => {
        m.any().on(trigger, { to: [active], handler: () => ({ state: active }) });
      },
    });
    const seen: Array<{ from: string; to: string; transitioned: boolean }> = [];
    actor.on("transition", {
      fn: (info) => seen.push({ from: info.from, to: info.to, transitioned: info.transitioned }),
    });
    actor.send(trigger.create());
    expect(seen).toEqual([{ from: "idle", to: "active", transitioned: true }]);
  });

  test("cascaded events each get their own transition hook call", () => {
    const a = state("a")();
    const b = state("b")();
    const c = state("c")();
    const start = event("START")();
    const next = event("NEXT")();
    const actor = Actor({
      inputs: [start],
      internal: [next],
      states: [a, b, c],
      initial: a,
      setup: (m) => {
        m.state(a).on(start, { to: [b], handler: () => ({ state: b }) });
        m.state(b)
          .effect({ name: "emitNext", fn: ({ emit }) => emit(next.create()) })
          .on(next, { to: [c], handler: () => ({ state: c }) });
      },
    });
    const seen: Array<{ from: string; to: string }> = [];
    actor.on("transition", { fn: (info) => seen.push({ from: info.from, to: info.to }) });
    actor.send(start.create());
    expect(new Set(seen.map((s) => `${s.from}->${s.to}`))).toEqual(new Set(["a->b", "b->c"]));
  });
});

describe("Actor handler emits its own internal events", () => {
  test("the internal event is handled after the step, in the same send, with change fired once", () => {
    const idle = state("idle")();
    const router = state("router")();
    const a = state("a")();
    const begin = event("GO")();
    const chosen = event("CHOSEN")();
    const actor = Actor({
      inputs: [begin],
      internal: [chosen],
      states: [idle, router, a],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(begin, {
          to: [router],
          handler: () => ({ state: router, emit: [chosen.create()] }),
        });
        m.state(router).on(chosen, { to: [a], handler: () => ({ state: a }) });
      },
    });
    const transitions: string[] = [];
    const changes: string[] = [];
    actor.on("transition", { fn: (info) => transitions.push(`${info.from}->${info.to}`) });
    actor.on("change", { fn: (snap) => changes.push(snap.path[0]) });
    actor.send(begin.create());
    expect(transitions).toEqual(["idle->router", "router->a"]);
    // The first change is the snapshot on subscribe; the send fires one more, with the end state.
    expect(changes).toEqual(["idle", "a"]);
    expect(actor.state.name).toBe("a");
  });

  test("an output emitted by the internal event's handler arrives after the step", () => {
    const idle = state("idle")();
    const router = state("router")();
    const begin = event("GO")();
    const chosen = event("CHOSEN")();
    const done = event("DONE")();
    const actor = Actor({
      inputs: [begin],
      internal: [chosen],
      outputs: [done],
      states: [idle, router],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(begin, {
          to: [router],
          handler: () => ({ state: router, emit: [chosen.create()] }),
        });
        m.state(router).on(chosen, {
          to: [],
          handler: () => ({ emit: [done.create()] }),
        });
      },
    });
    const seen: string[] = [];
    actor.on("output", { fn: (e) => seen.push(e.type) });
    actor.on("transition", { fn: (info) => seen.push(`${info.from}->${info.to}`) });
    actor.on("change", { fn: (snap) => seen.push(`change:${snap.path[0]}`) });
    actor.send(begin.create());
    expect(seen).toEqual([
      "change:idle",
      "idle->router",
      "router->router",
      "DONE",
      "change:router",
    ]);
  });
});

describe("Actor handler state", () => {
  test("an on handler carries the current payload into the next state without a guard", () => {
    const pending = state("pending")<{ id: string }>();
    const approved = state("approved")<{ id: string }>();
    const approve = event("APPROVE")();

    const actor = Actor({
      inputs: [approve],
      states: [pending, approved],
      initial: pending.create({ id: "c-1" }),
      setup: (m) => {
        m.state(pending).on(approve, {
          to: [approved],
          handler: (_e, { state }) => ({ state: approved.create(state.payload) }),
        });
      },
    });

    actor.send(approve.create());
    expect(actor.snapshot()).toMatchObject({ path: ["approved"], payload: { id: "c-1" } });
  });

  test("an onAny handler narrows on state.name", () => {
    const pending = state("pending")<{ id: string }>();
    const idle = state("idle")();
    const ping = event("PING")();
    const seen: string[] = [];

    const actor = Actor({
      inputs: [ping],
      states: [idle, pending],
      initial: pending.create({ id: "c-2" }),
      setup: (m) => {
        m.any().on(ping, {
          handler: (_e, { state }) => {
            seen.push(state.name === "pending" ? state.payload.id : state.name);
            return {};
          },
        });
      },
    });

    actor.send(ping.create());
    expect(seen).toEqual(["c-2"]);
  });

  test("the handler state follows the machine after a transition", () => {
    const first = state("first")<{ n: number }>();
    const second = state("second")<{ n: number }>();
    const next = event("NEXT")();
    const seen: Array<{ name: string; payload: unknown }> = [];

    const actor = Actor({
      inputs: [next],
      states: [first, second],
      initial: first.create({ n: 1 }),
      setup: (m) => {
        m.state(first).on(next, {
          to: [second],
          handler: (_e, { state }) => ({ state: second.create({ n: state.payload.n + 1 }) }),
        });
        m.state(second).on(next, {
          handler: (_e, { state }) => {
            seen.push(state);
            return {};
          },
        });
      },
    });

    actor.send(next.create());
    actor.send(next.create());
    expect(seen).toEqual([{ name: "second", payload: { n: 2 } }]);
  });
});

describe("Handlers that return nothing", () => {
  test("a handler with no return stays and sets no error", () => {
    const locked = state("locked")();
    const unlocked = state("unlocked")();
    const enter = event("ENTER")<{ code: string }>();
    const actor = Actor({
      inputs: [enter],
      states: [locked, unlocked],
      initial: locked,
      setup: (m) => {
        m.state(locked).on(enter, {
          to: [unlocked],
          handler: (e) => {
            if (e.payload.code === "1234") return { state: unlocked };
          },
        });
      },
    });
    actor.send(enter.create({ code: "0000" }));
    expect({ path: actor.snapshot().path, error: actor.snapshot().error }).toEqual({
      path: ["locked"],
      error: undefined,
    });
    actor.send(enter.create({ code: "1234" }));
    expect(actor.snapshot().path).toEqual(["unlocked"]);
  });
});

describe("Actor event identity and lookups", () => {
  test("is() narrows an event with a payload in handler, effect and transition hook", () => {
    const start = event("GO")<{ id: number }>();
    const idle = state("idle")();
    const busy = state("busy")();
    const seen: boolean[] = [];
    const actor = Actor({
      inputs: [start],
      states: [idle, busy],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(start, {
          to: [busy],
          handler: (e) => {
            seen.push(start.is(e));
            return { state: busy };
          },
        });
        m.state(busy).effect({
          name: "x",
          fn: ({ event: e }) => {
            seen.push(start.is(e));
          },
        });
      },
    });
    actor.on("transition", { fn: ({ event: e }) => seen.push(start.is(e)) });
    actor.send(start.create({ id: 1 }));
    expect(seen).toEqual([true, true, true]);
  });

  test("an event without a payload reaches the handler with an empty one, and the caller's object is not changed", () => {
    const start = event("GO")();
    const idle = state("idle")();
    const seen: unknown[] = [];
    const actor = Actor({
      inputs: [start],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(start, {
          handler: (e) => {
            seen.push(e);
          },
        });
      },
    });
    const frozen = Object.freeze(start.create());
    actor.send(frozen);
    expect([seen, "payload" in frozen]).toEqual([[{ type: "GO", payload: {} }], false]);
  });

  test("a hand-built event without the brand is still rejected by is()", () => {
    const start = event("GO")();
    const idle = state("idle")();
    const seen: boolean[] = [];
    const actor = Actor({
      inputs: [start],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(start, {
          handler: (e) => {
            seen.push(start.is(e));
          },
        });
      },
    });
    const handBuilt = { type: start.type };
    actor.send(handBuilt);
    expect(seen).toEqual([false]);
  });

  test("an event named after an Object.prototype member with no handler is not handled", () => {
    const toStringEvent = event("toString")();
    const idle = state("idle")();
    const busy = state("busy")();
    const start = event("GO")();
    const transitions: string[] = [];
    const actor = Actor({
      inputs: [toStringEvent, start],
      states: [idle, busy],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(start, { to: [busy], handler: () => ({ state: busy }) });
      },
    });
    actor.on("transition", { fn: (i) => transitions.push(i.event.type) });
    actor.send(toStringEvent.create());
    expect([actor.state.name, transitions]).toEqual(["idle", []]);
  });

  test("a state named constructor builds and runs", () => {
    const constructor = state("constructor")();
    const start = event("GO")();
    const actor = Actor({
      inputs: [start],
      states: [constructor],
      initial: constructor,
      setup: (m) => {
        m.state(constructor).on(start, { handler: () => {} });
      },
    });
    expect(actor.state.name).toBe("constructor");
  });

  test("a change subscriber that sends does not leave later subscribers on an older snapshot", () => {
    const start = event("GO")();
    const other = event("OTHER")();
    const idle = state("idle")();
    const busy = state("busy")();
    const end = state("end")();
    const seen: string[] = [];
    const actor = Actor({
      inputs: [start, other],
      states: [idle, busy, end],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(start, { to: [busy], handler: () => ({ state: busy }) });
        m.state(busy).on(other, { to: [end], handler: () => ({ state: end }) });
      },
    });
    actor.on("change", {
      fn: (s) => {
        if (s.path[0] === "busy") actor.send(other.create());
      },
    });
    actor.on("change", { fn: (s) => seen.push(s.path[0] ?? "") });
    actor.send(start.create());
    expect(seen).toEqual(["idle", "end"]);
  });
});

test("a null payload reaches the handler as null, on the object that was sent", () => {
  const idle = state("idle")();
  const start = event("START")();
  const seen: unknown[] = [];
  const actor = Actor({
    inputs: [start],
    states: [idle],
    initial: idle,
    setup: (m) => {
      m.state(idle).on(start, {
        handler: (received) => {
          seen.push(received);
          return {};
        },
      });
    },
  });
  const sent = Object.assign(start.create(), { payload: null });
  actor.inject(sent);
  expect(seen[0]).toBe(sent);
  expect([start.is(seen[0]), seen]).toEqual([true, [{ type: "START", payload: null }]]);
});
