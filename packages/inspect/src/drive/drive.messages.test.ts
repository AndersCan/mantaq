import { Actor, VirtualClock, event, state } from "@mantaq/core";
import { createActorMap, onOutput } from "@mantaq/sugar";
import type { AnyActor } from "@mantaq/core";
import type { VizActorRef, VizJson, VizLiveState, VizStep } from "@mantaq/viz";
import { expect, test } from "vite-plus/test";
import { createDriver } from "./drive.ts";
import { droppedMessage } from "../fixtures/dropped-message.ts";
import { kitchen as kitchenMachine } from "../fixtures/kitchen.ts";

const send = (name: string, options: { payload?: VizJson; actor?: VizActorRef } = {}): VizStep => ({
  kind: "event",
  event: name,
  payload: options.payload ?? {},
  ...(options.actor === undefined ? {} : { actor: options.actor }),
});

const dishes = () =>
  createDriver({
    id: "kitchen",
    create: () => {
      const clock = VirtualClock();
      const made = droppedMessage.create({ clock });
      return { actor: made.actor, clock, made };
    },
  });

test("a message the waiter takes names the kitchen as sender, and the step itself has none", () => {
  const live = dishes().step(send("DISH_COOKED"));
  expect(live.last?.message).toBeUndefined();
  expect(live.after).toEqual([
    expect.objectContaining({
      actor: { region: "waiter" },
      event: "DISH_READY",
      from: "waiter.serving",
      to: "waiter.carryingDish",
      outcome: "transition",
      message: { sender: "", dropped: null },
    }),
  ]);
});

test("a message the waiter has no handler for is an ignored entry dropped as noHandler", () => {
  const driver = dishes();
  driver.step(send("BREAK_STARTED", { actor: { region: "waiter" } }));
  const live = driver.step(send("DISH_COOKED"));
  expect(live.after).toEqual([
    expect.objectContaining({
      actor: { region: "waiter" },
      event: "DISH_READY",
      from: "waiter.onBreak",
      to: "waiter.onBreak",
      outcome: "ignored",
      effects: [],
      error: null,
      message: { sender: "", dropped: "noHandler" },
    }),
  ]);
  expect(live.after[0]?.context).toEqual({});
});

const kitchen = (effectMode: "held" | "real") =>
  createDriver(
    {
      id: "kitchen",
      create: () => {
        const clock = VirtualClock();
        const made = kitchenMachine.create({ clock });
        return { actor: made.actor, clock, made };
      },
    },
    { effectMode },
  );
const order = send("ORDER_PLACED", { payload: { dish: "soup" } });

test("a pool: waiting orders are taken, and each message names its sender", () => {
  const driver = kitchen("held");
  const first = driver.step(order);
  const dish = { items: ["soup"], worker: "w1" };
  expect(first.after.map((entry) => [entry.actor, entry.message])).toEqual([
    [{ region: "orders" }, { sender: "", dropped: null, payload: { item: "soup" } }],
    [
      { map: "cooks", key: "w1" },
      { sender: "orders", dropped: null, payload: dish },
    ],
  ]);
  driver.step(order);
  const third = driver.step(order);
  expect(third.after.map((entry) => [entry.to, entry.message])).toEqual([
    ["orders.workWaiting", { sender: "", dropped: null, payload: { item: "soup" } }],
  ]);
});

test("a pool: a cook that finishes reports to the inbox, which hands over the waiting dish", () => {
  const driver = kitchen("held");
  for (const _ of [1, 2, 3]) driver.step(order);
  const live = driver.step(send("orders.RUN_SUCCEEDED", { actor: { map: "cooks", key: "w1" } }));
  expect(live.after.map((entry) => [entry.actor, entry.message])).toEqual([
    [
      { map: "cooks", key: "w1" },
      { sender: "orders", dropped: null, payload: { items: ["soup"], worker: "w1" } },
    ],
    [
      { region: "orders" },
      { sender: "cooks", dropped: null, payload: { items: ["soup"], worker: "w1" } },
    ],
  ]);
});

const start = event("START")();
const ping = event("PING")();
const kick = event("KICK")();
const pong = event("PONG")();
const idle = state("idle")();

test("a receiver that sends during its own handler is not named as the sender of its own message", () => {
  const driver = createDriver({
    id: "a",
    create: () => {
      const clock = VirtualClock();
      const b = Actor({
        inputs: [ping],
        outputs: [pong],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(ping, { handler: () => ({ emit: [pong.create()] }) });
        },
      });
      const a = Actor({
        inputs: [start, pong],
        outputs: [ping],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle)
            .on(start, { handler: () => ({ emit: [ping.create()] }) })
            .on(pong, { handler: () => ({}) });
        },
      });
      onOutput(a, (out) => b.send(out as never));
      onOutput(b, (out) => a.send(out as never));
      return { actor: a, clock, made: { actor: a, b } };
    },
  });
  const live = driver.step(send("START"));
  expect(live.after.map((entry) => [entry.event, entry.message])).toEqual([
    ["PING", { sender: "", dropped: null }],
    ["PONG", { sender: "b", dropped: null }],
  ]);
});

const go = event("GO")();
const tick = event("TICK")();
const first = state("first")();
const second = state("second")();
const third = state("third")();

test("a receiver whose own effect moves it first still has the message on the entry for the event", () => {
  const driver = createDriver(
    {
      id: "a",
      create: () => {
        const clock = VirtualClock();
        const target = Actor({
          inputs: [ping],
          internal: [tick],
          states: [first, second, third],
          initial: first,
          clock,
          setup: (m) => {
            m.state(first).on(ping, { to: [second], handler: () => ({ state: second }) });
            m.state(second)
              .effect({
                name: "tick",
                sends: [tick],
                fn: async ({ emit }) => emit(tick.create()),
              })
              .on(tick, { to: [third], handler: () => ({ state: third }) });
          },
        });
        const root = Actor({
          inputs: [go],
          outputs: [ping],
          states: [idle],
          initial: idle,
          clock,
          setup: (m) => {
            m.state(idle).on(go, { handler: () => ({ emit: [ping.create()] }) });
          },
        });
        onOutput(root, (out) => target.send(out as never));
        return { actor: root, clock, made: { actor: root, target } };
      },
    },
    { effectMode: "real" },
  );
  const live = driver.step(send("GO"));
  expect(live.after.map((entry) => [entry.event, entry.message])).toEqual([
    ["TICK", undefined],
    ["PING", { sender: "", dropped: null }],
  ]);
});

test("a receiver that sends itself the same event while handling it keeps each message on its own entry", () => {
  const driver = createDriver(
    {
      id: "a",
      create: () => {
        const clock = VirtualClock();
        let again = false;
        const target: ReturnType<typeof Actor> = Actor({
          inputs: [ping],
          states: [first, second],
          initial: first,
          clock,
          setup: (m) => {
            m.state(first).on(ping, { to: [second], handler: () => ({ state: second }) });
            m.state(second)
              .on(ping, { to: [second], handler: () => ({ state: second }) })
              .effect({
                name: "again",
                sends: [],
                fn: () => {
                  if (again) return;
                  again = true;
                  target.send(ping.create() as never);
                },
              });
          },
        });
        const root = Actor({
          inputs: [go],
          outputs: [ping],
          states: [idle],
          initial: idle,
          clock,
          setup: (m) => {
            m.state(idle).on(go, { handler: () => ({ emit: [ping.create()] }) });
          },
        });
        onOutput(root, (out) => target.send(out as never));
        return { actor: root, clock, made: { actor: root, target } };
      },
    },
    { effectMode: "real" },
  );
  const live = driver.step(send("GO"));
  expect(live.after.map((entry) => [entry.from, entry.to, entry.message])).toEqual([
    ["target.second", "target.second", { sender: null, dropped: null }],
    ["target.first", "target.second", { sender: "", dropped: null }],
  ]);
});

const step1 = state("step1")();

test("a message sent back to the machine that is being stepped is a message, not the step", () => {
  const driver = createDriver({
    id: "a",
    create: () => {
      const clock = VirtualClock();
      const other = Actor({
        inputs: [ping],
        outputs: [go],
        states: [step1],
        initial: step1,
        clock,
        setup: (m) => {
          m.state(step1).on(ping, { handler: () => ({ emit: [go.create()] }) });
        },
      });
      const root = Actor({
        inputs: [go],
        outputs: [ping],
        states: [idle, first],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(go, {
            to: [first],
            handler: () => ({ state: first, emit: [ping.create()] }),
          });
          m.state(first).on(go, { to: [first], handler: () => ({ state: first }) });
        },
      });
      onOutput(root, (out) => other.send(out as never));
      onOutput(other, (out) => root.send(out as never));
      return { actor: root, clock, made: { actor: root, other } };
    },
  });
  const live = driver.step(send("GO"));
  expect(live.last?.message).toBeUndefined();
  expect(live.after.map((entry) => [entry.actor, entry.event, entry.message?.sender])).toEqual([
    [{ region: "other" }, "PING", ""],
    [undefined, "GO", "other"],
  ]);
});

test("a message the machine itself has no handler for is dropped, with its own state name", () => {
  const driver = createDriver({
    id: "a",
    create: () => {
      const clock = VirtualClock();
      const caller = Actor({
        inputs: [go],
        outputs: [ping],
        states: [step1],
        initial: step1,
        clock,
        setup: (m) => {
          m.state(step1).on(go, { handler: () => ({ emit: [ping.create()] }) });
        },
      });
      const root = Actor({
        inputs: [ping],
        states: [idle],
        initial: idle,
        clock,
        setup: () => {},
      });
      onOutput(caller, (out) => root.send(out as never));
      return { actor: root, clock, made: { actor: root, caller } };
    },
  });
  const live = driver.step(send("GO", { actor: { region: "caller" } }));
  expect(live.after).toEqual([
    expect.objectContaining({
      from: "idle",
      to: "idle",
      outcome: "ignored",
      message: { sender: "caller", dropped: "noHandler" },
    }),
  ]);
  expect(live.after[0]).not.toHaveProperty("actor");
});

test("stepping a machine that sends itself the same event keeps the step's own entry free of a message", () => {
  const driver = createDriver(
    {
      id: "a",
      create: () => {
        const clock = VirtualClock();
        let again = false;
        const target: ReturnType<typeof Actor> = Actor({
          inputs: [ping],
          states: [first, second],
          initial: first,
          clock,
          setup: (m) => {
            m.state(first).on(ping, { to: [second], handler: () => ({ state: second }) });
            m.state(second)
              .on(ping, { to: [second], handler: () => ({ state: second }) })
              .effect({
                name: "again",
                sends: [],
                fn: () => {
                  if (again) return;
                  again = true;
                  target.send(ping.create() as never);
                },
              });
          },
        });
        const root = Actor({ inputs: [go], states: [idle], initial: idle, clock, setup: () => {} });
        return { actor: root, clock, made: { actor: root, target } };
      },
    },
    { effectMode: "real" },
  );
  const live = driver.step(send("PING", { actor: { region: "target" } }));
  expect(live.last).toEqual(expect.objectContaining({ from: "target.first", to: "target.second" }));
  expect(live.last?.message).toBeUndefined();
  expect(live.after.map((entry) => entry.message)).toEqual([{ sender: null, dropped: null }]);
});

test("a sender named in a later step does not change a message an earlier step reported", () => {
  const driver = createDriver({
    id: "a",
    create: () => {
      const clock = VirtualClock();
      const target = Actor({
        inputs: [ping],
        states: [step1],
        initial: step1,
        clock,
        setup: (m) => {
          m.state(step1).on(ping, { to: [step1], handler: () => ({ state: step1 }) });
        },
      });
      const root = Actor({
        inputs: [go],
        outputs: [ping],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(go, { handler: () => ({ emit: [ping.create()] }) });
        },
      });
      onOutput(root, (out) => target.send(out as never));
      clock.setTimeout(10, { cb: () => target.send(ping.create() as never) });
      return { actor: root, clock, made: { actor: root, target } };
    },
  });
  const timed = driver.step({ kind: "advance", ms: 10 });
  expect(timed.last?.message).toEqual({ sender: null, dropped: null });
  driver.step(send("GO"));
  expect(timed.last?.message).toEqual({ sender: null, dropped: null });
});

const hop1 = event("HOP1")();
const hop2 = event("HOP2")();

test("a chain of three parts names each sender by the event it sent", () => {
  interface LinkOptions {
    input: typeof hop1 | typeof hop2;
    output?: typeof hop2;
  }
  function link(options: LinkOptions) {
    const { input, output } = options;
    return Actor({
      inputs: [input],
      outputs: output === undefined ? [] : [output],
      states: [step1],
      initial: step1,
      setup: (m) => {
        m.state(step1).on(input, {
          handler: () => (output === undefined ? {} : { emit: [output.create()] }),
        });
      },
    });
  }
  const driver = createDriver({
    id: "a",
    create: () => {
      const clock = VirtualClock();
      const middle = link({ input: hop1, output: hop2 });
      const last = link({ input: hop2 });
      const root = Actor({
        inputs: [go],
        outputs: [hop1],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(go, { handler: () => ({ emit: [hop1.create()] }) });
        },
      });
      onOutput(root, (out) => middle.send(out as never));
      onOutput(middle, (out) => last.send(out as never));
      return { actor: root, clock, made: { actor: root, middle, last } };
    },
  });
  const live = driver.step(send("GO"));
  expect(live.after.map((entry) => [entry.event, entry.message])).toEqual([
    ["HOP1", { sender: "", dropped: null }],
    ["HOP2", { sender: "middle", dropped: null }],
  ]);
});

test("a message with no known sender is not named by an output of another event", () => {
  const driver = createDriver({
    id: "a",
    create: () => {
      const clock = VirtualClock();
      const target = Actor({
        inputs: [ping],
        states: [step1],
        initial: step1,
        clock,
        setup: (m) => {
          m.state(step1).on(ping, { to: [step1], handler: () => ({ state: step1 }) });
        },
      });
      const root = Actor({
        inputs: [go],
        outputs: [hop1],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(go, {
            to: [idle],
            handler: () => ({ state: idle, emit: [hop1.create()] }),
          });
        },
      });
      clock.setTimeout(10, { cb: () => target.send(ping.create() as never) });
      clock.setTimeout(20, { cb: () => root.send(go.create()) });
      return { actor: root, clock, made: { actor: root, target } };
    },
  });
  const live = driver.step({ kind: "advance", ms: 20 });
  const messages = [live.last, ...live.after].map((entry) => [
    entry?.event,
    entry?.message?.sender,
  ]);
  expect(messages).toContainEqual(["PING", null]);
});

test("a message of the step's own event to another part is a message while the stepped machine is unwrapped", () => {
  const driver = createDriver(
    {
      id: "a",
      create: () => {
        const clock = VirtualClock();
        const other = Actor({
          inputs: [go],
          states: [step1],
          initial: step1,
          clock,
          setup: (m) => {
            m.state(step1).on(go, { to: [step1], handler: () => ({ state: step1 }) });
          },
        });
        const root = Actor({
          inputs: [go],
          states: [idle, first],
          initial: idle,
          clock,
          setup: (m) => {
            m.state(idle).on(go, { to: [first], handler: () => ({ state: first }) });
            m.state(first).effect({
              name: "poke",
              sends: [],
              fn: () => {
                other.send(go.create() as never);
              },
            });
          },
        });
        return { actor: root, clock, made: { actor: root, other } };
      },
    },
    { effectMode: "real" },
  );
  const live = driver.step(send("GO"));
  expect(live.after.map((entry) => [entry.actor, entry.event, entry.message?.sender])).toEqual([
    [{ region: "other" }, "GO", null],
  ]);
});

test("the step's own entry is last even when a message of the same event to the same machine is recorded first", () => {
  const driver = createDriver(
    {
      id: "a",
      create: () => {
        const clock = VirtualClock();
        const other = Actor({
          inputs: [ping],
          outputs: [go],
          states: [step1],
          initial: step1,
          clock,
          setup: (m) => {
            m.state(step1).on(ping, { handler: () => ({ emit: [go.create()] }) });
          },
        });
        const root: ReturnType<typeof Actor> = Actor({
          inputs: [go],
          states: [idle, first, second],
          initial: idle,
          clock,
          setup: (m) => {
            m.state(idle).on(go, { to: [first], handler: () => ({ state: first }) });
            m.state(first)
              .on(go, { to: [second], handler: () => ({ state: second }) })
              .effect({
                name: "poke",
                sends: [],
                fn: () => {
                  other.send(ping.create() as never);
                },
              });
          },
        });
        onOutput(other, (out) => root.send(out as never));
        return { actor: root, clock, made: { actor: root, other } };
      },
    },
    { effectMode: "real" },
  );
  const live = driver.step(send("GO"));
  expect([live.last?.from, live.last?.to, live.last?.message]).toEqual([
    "idle",
    "first",
    undefined,
  ]);
});

test("a map child whose output wiring is added after spawn is still named as the sender", () => {
  const driver = createDriver({
    id: "a",
    create: () => {
      const clock = VirtualClock();
      const target = Actor({
        inputs: [ping],
        states: [step1],
        initial: step1,
        clock,
        setup: (m) => {
          m.state(step1).on(ping, { to: [step1], handler: () => ({ state: step1 }) });
        },
      });
      const cooks = createActorMap(() =>
        Actor({
          inputs: [kick],
          outputs: [ping],
          states: [step1],
          initial: step1,
          clock,
          setup: (m) => {
            m.state(step1).on(kick, { handler: () => ({ emit: [ping.create()] }) });
          },
        }),
      );
      const root = Actor({
        inputs: [go],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(go, { to: [idle], handler: () => ({ state: idle }) });
        },
      });
      root.on("transition", {
        fn: () => {
          if (cooks.has("w1")) return;
          cooks.spawn("w1");
          onOutput(cooks.get("w1") as never, (out: { type: string }) => target.send(out as never));
        },
      });
      return { actor: root, clock, made: { actor: root, cooks, target } };
    },
  });
  driver.step(send("GO"));
  const live = driver.step(send("KICK", { actor: { map: "cooks", key: "w1" } }));
  expect(live.after.map((entry) => [entry.event, entry.message?.sender])).toEqual([
    ["PING", "cooks"],
  ]);
});

test("a part whose change makes app code send names that part", () => {
  const driver = createDriver({
    id: "pair",
    create: () => {
      const clock = VirtualClock();
      const b = Actor({
        inputs: [ping],
        outputs: [],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(ping, { handler: () => ({}) });
        },
      });
      const a = Actor({
        inputs: [kick],
        outputs: [],
        states: [idle, second],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(kick, { to: [second], handler: () => ({ state: second }) });
        },
      });
      a.on("change", { fn: () => b.send(ping.create() as never) });
      const root = Actor({
        inputs: [go],
        outputs: [],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(go, { handler: () => ({}) });
        },
      });
      return { actor: root, clock, made: { actor: root, a, b } };
    },
  });
  const live = driver.step(send("KICK", { actor: { region: "a" } }));
  expect(live.after.map((entry) => [entry.actor, entry.event, entry.message])).toEqual([
    [{ region: "b" }, "PING", { sender: "a", dropped: null }],
  ]);
});

/** Parts a (handles KICK: moves), b and c (handle PING), and a root that handles GO. */
function trio(options: { onGo?: (parts: { b: AnyActor<unknown> }) => void } = {}) {
  const clock = VirtualClock();
  interface ListenerOptions {
    input: typeof ping | typeof kick;
    handler: () => object;
  }
  function listener(settings: ListenerOptions) {
    const { input, handler } = settings;
    return Actor({
      inputs: [input],
      outputs: [],
      states: [idle, second],
      initial: idle,
      clock,
      setup: (m) => {
        m.state(idle).on(input, { to: [second], handler });
      },
    });
  }
  const b = listener({ input: ping, handler: () => ({}) });
  const c = listener({ input: ping, handler: () => ({}) });
  const a = listener({ input: kick, handler: () => ({ state: second }) });
  const root = Actor({
    inputs: [go],
    outputs: [],
    states: [idle],
    initial: idle,
    clock,
    setup: (m) => {
      m.state(idle).on(go, { handler: () => ({}) });
    },
  });
  root.on("transition", { fn: () => options.onGo?.({ b }) });
  const driver = createDriver({
    id: "trio",
    create: () => ({ actor: root, clock, made: { actor: root, a, b, c } }),
  });
  return { driver, a, b, c };
}

test("a second send in the same change still names the part that changed", () => {
  const { driver, a, b, c } = trio();
  a.on("change", {
    fn: () => {
      b.send(ping.create() as never);
      c.send(ping.create() as never);
    },
  });
  const live = driver.step(send("KICK", { actor: { region: "a" } }));
  expect(live.after.map((entry) => [entry.actor, entry.message?.sender])).toEqual([
    [{ region: "b" }, "a"],
    [{ region: "c" }, "a"],
  ]);
});

test("app code that sends after a step ends is not named after the step's last mover", () => {
  const { driver, b } = trio();
  let last: VizLiveState | null = null;
  driver.listen?.((state) => {
    last = state;
  });
  driver.step(send("KICK", { actor: { region: "a" } }));
  b.send(ping.create() as never);
  const after = (last as VizLiveState | null)?.after ?? [];
  expect(after.map((entry) => [entry.actor, entry.event, entry.message?.sender])).toEqual([
    [{ region: "b" }, "PING", null],
  ]);
});
