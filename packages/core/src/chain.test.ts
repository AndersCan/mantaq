import { describe, expect, test } from "vite-plus/test";
import { Actor } from "./index.ts";
import { event } from "./event.ts";
import { state } from "./state.ts";

describe("chained builder", () => {
  test("one state's links register on that state, in call order", () => {
    const idle = state("idle")();
    const busy = state("busy")();
    const advance = event("GO")();
    const halt = event("STOP")();
    const actor = Actor({
      inputs: [advance, halt],
      states: [idle, busy],
      initial: idle,
      setup: (m) => {
        m.state(idle)
          .on(advance, { to: [busy], handler: () => ({ state: busy }) })
          .on(halt, { handler: () => ({}) });
      },
    });
    actor.send(advance.create());
    expect({ targets: actor.options.targets, state: actor.state.name }).toEqual({
      targets: { idle: { GO: ["busy"], STOP: [] } },
      state: "busy",
    });
  });

  test("m.state(s) called again adds to the same state", () => {
    const idle = state("idle")();
    const busy = state("busy")();
    const advance = event("GO")();
    const halt = event("STOP")();
    const actor = Actor({
      inputs: [advance, halt],
      states: [idle, busy],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(advance, { to: [busy], handler: () => ({ state: busy }) });
        m.state(idle).on(halt, { handler: () => ({}) });
      },
    });
    expect(actor.options.targets).toEqual({ idle: { GO: ["busy"], STOP: [] } });
  });

  test("the same event twice on one state: the later handler wins", () => {
    const idle = state("idle")();
    const busy = state("busy")();
    const advance = event("GO")();
    const actor = Actor({
      inputs: [advance],
      states: [idle, busy],
      initial: idle,
      setup: (m) => {
        m.state(idle)
          .on(advance, { to: [busy], handler: () => ({ state: busy }) })
          .on(advance, { to: [idle], handler: () => ({ state: idle }) });
      },
    });
    actor.send(advance.create());
    expect(actor.state.name).toBe("idle");
  });

  test("effects of one state append in link order", () => {
    const idle = state("idle")();
    const advance = event("GO")();
    const actor = Actor({
      inputs: [advance],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle)
          .effect({ name: "first", fn: () => undefined })
          .effect({ name: "second", fn: () => undefined });
      },
    });
    expect({ names: actor.options.effects["idle"]?.map((entry) => entry.name) }).toEqual({
      names: ["first", "second"],
    });
  });

  test("m.any().on applies from every state and records under Any", () => {
    const idle = state("idle")();
    const busy = state("busy")();
    const reset = event("RESET")();
    const actor = Actor({
      inputs: [reset],
      states: [idle, busy],
      initial: busy,
      setup: (m) => {
        m.any().on(reset, { to: [idle], handler: () => ({ state: idle }) });
      },
    });
    actor.send(reset.create());
    expect({ targets: actor.options.targets, state: actor.state.name }).toEqual({
      targets: { Any: { RESET: ["idle"] } },
      state: "idle",
    });
  });

  test("m.any().on moves only when the state's own handler did not move", () => {
    const first = state("first")();
    const second = state("second")();
    const third = state("third")();
    const advance = event("advance")();
    const actor = Actor({
      inputs: [advance],
      states: [first, second, third],
      initial: first,
      setup: (m) => {
        m.state(first).on(advance, { to: [second], handler: () => ({ state: second }) });
        m.any().on(advance, { to: [third], handler: () => ({ state: third }) });
      },
    });
    actor.send(advance.create());
    expect(actor.state.name).toBe("second");
  });

  test("m.any().on moves from a state whose own handler stays", () => {
    const first = state("first")();
    const second = state("second")();
    const third = state("third")();
    const advance = event("advance")();
    const actor = Actor({
      inputs: [advance],
      states: [first, second, third],
      initial: second,
      setup: (m) => {
        m.any().on(advance, { to: [third], handler: () => ({ state: third }) });
      },
    });
    actor.send(advance.create());
    expect(actor.state.name).toBe("third");
  });
});
