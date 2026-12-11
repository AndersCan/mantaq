import { Actor, event, state } from "./index.ts";
import { describe, expect, test } from "vite-plus/test";
import type { ErrorInfo } from "./index.ts";

const tick = event("tick")();
const start = event("start")();
const idle = state("idle")();
const done = state("done")();

/** An actor that moves from idle to done on `tick`, which is declared in `internal` only. */
function tickActor() {
  return Actor({
    inputs: [start],
    internal: [tick],
    states: [idle, done],
    initial: idle,
    setup: (m) => {
      m.state(idle).on(tick, { to: [done], handler: () => ({ state: done }) });
    },
  });
}

describe("Actor.send with internal events", () => {
  test("send of an event declared internal enters the error state as unhandled", () => {
    const actor = tickActor();
    const seen: ErrorInfo[] = [];
    actor.on("error", { fn: (info) => seen.push(info) });
    // @ts-expect-error send's type takes inputs only; a JavaScript caller can still pass an internal event.
    actor.send(tick.create());
    expect(actor.snapshot().path).toEqual(["__error"]);
    expect(seen).toMatchObject([
      { reason: "unhandled", state: { name: "idle" }, event: { type: "tick" } },
    ]);
  });

  test("inject still delivers an internal event", () => {
    const actor = tickActor();
    actor.inject(tick.create());
    expect(actor.snapshot().path).toEqual(["done"]);
  });

  test("send accepts an event declared in both inputs and internal", () => {
    const actor = Actor({
      inputs: [start, tick],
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
