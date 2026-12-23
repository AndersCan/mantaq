import { Actor, event, state } from "./index.ts";
import { describe, expect, test } from "vite-plus/test";

describe("delivery failures", () => {
  test("an internal event no state handles sends the actor to __error", () => {
    const idle = state("idle")();
    const go = event("go")();
    const done = event("done")();
    const actor = Actor({
      inputs: [go],
      internal: [done],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).effect({
          name: "finish",
          sends: [done],
          fn: ({ emit }) => emit(done.create()),
        });
      },
    });
    expect(actor.state.name).toBe("__error");
  });

  test("an internal event no state handles sends the actor to __error while another event waits behind it", () => {
    const idle = state("idle")();
    const go = event("go")();
    const lost = event("lost")();
    const known = event("known")();
    const actor = Actor({
      inputs: [go],
      internal: [lost, known],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle)
          .on(go, { handler: () => ({ emit: [lost.create(), known.create()] }) })
          .on(known, { handler: () => ({}) });
      },
    });
    actor.send(go.create());
    expect({ state: actor.state.name, reason: actor.snapshot().error?.reason }).toEqual({
      state: "__error",
      reason: "unhandled",
    });
  });

  test("a region output that is an internal event of the parent, with no handler, sends the parent to __error", () => {
    const childIdle = state("childIdle")();
    const parentIdle = state("parentIdle")();
    const go = event("go")();
    const tell = event("tell")();
    const child = Actor({
      inputs: [go],
      outputs: [tell],
      states: [childIdle],
      initial: childIdle,
      setup: (m) => {
        m.state(childIdle).on(go, { handler: () => ({ emit: [tell.create()] }) });
      },
    });
    const parent = Actor({
      inputs: [],
      internal: [tell],
      states: [parentIdle],
      initial: parentIdle,
      regions: { child },
      setup: () => {},
    });
    child.send(go.create());
    expect(parent.state.name).toBe("__error");
  });

  test("when the first emit of an effect after an await moves the machine, the second is never handled", async () => {
    const start = state("start")();
    const next = state("next")();
    const go = event("go")();
    const first = event("first")();
    const second = event("second")();
    const handled: string[] = [];
    const actor = Actor({
      inputs: [go],
      internal: [first, second],
      states: [start, next],
      initial: start,
      setup: (m) => {
        m.state(start)
          .effect({
            name: "twice",
            sends: [first, second],
            fn: async ({ emit }) => {
              await Promise.resolve();
              emit(first.create());
              emit(second.create());
            },
          })
          .on(first, {
            to: [next],
            handler: () => {
              handled.push("first");
              return { state: next };
            },
          });
        for (const where of [start, next]) {
          m.state(where).on(second, {
            handler: () => {
              handled.push("second");
              return {};
            },
          });
        }
      },
    });
    await actor.settled();
    expect({ state: actor.state.name, handled }).toEqual({ state: "next", handled: ["first"] });
  });

  test("when the first emit of an initial effect moves the machine, a second one the new state does not handle sends it to __error", () => {
    const start = state("start")();
    const next = state("next")();
    const first = event("first")();
    const second = event("second")();
    const actor = Actor({
      inputs: [],
      internal: [first, second],
      states: [start, next],
      initial: start,
      setup: (m) => {
        m.state(start)
          .effect({
            name: "twice",
            sends: [first, second],
            fn: ({ emit }) => {
              emit(first.create());
              emit(second.create());
            },
          })
          .on(first, { to: [next], handler: () => ({ state: next }) });
      },
    });
    const { error } = actor.snapshot();
    expect({ reason: error?.reason, state: error?.state.name, event: error?.event.type }).toEqual({
      reason: "unhandled",
      state: "next",
      event: "second",
    });
  });
});
