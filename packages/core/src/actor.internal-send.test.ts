import { Actor, state, event } from "./index.ts";
import { describe, expect, test } from "vite-plus/test";

describe("Actor.send with internal events", () => {
  test("send ignores an event declared internal", () => {
    const tick = event("tick")();
    const go = event("go")();
    const idle = state("idle")();
    const done = state("done")();
    const actor = Actor({
      inputs: [go],
      internal: [tick],
      states: [idle, done],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(tick, { to: [done], handler: () => ({ state: done }) });
      },
    });
    (actor as unknown as { send(e: unknown): void }).send(tick.create());
    expect(actor.snapshot().path).toEqual(["idle"]);
  });

  test("inject still delivers an internal event", () => {
    const tick = event("tick")();
    const go = event("go")();
    const idle = state("idle")();
    const done = state("done")();
    const actor = Actor({
      inputs: [go],
      internal: [tick],
      states: [idle, done],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(tick, { to: [done], handler: () => ({ state: done }) });
      },
    });
    actor.inject(tick.create());
    expect(actor.snapshot().path).toEqual(["done"]);
  });

  test("send accepts an event declared in both inputs and internal", () => {
    const tick = event("tick")();
    const idle = state("idle")();
    const done = state("done")();
    const actor = Actor({
      inputs: [tick],
      internal: [tick],
      states: [idle, done],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(tick, { to: [done], handler: () => ({ state: done }) });
      },
    });
    actor.send(tick.create());
    expect(actor.snapshot().path).toEqual(["done"]);
  });
});
