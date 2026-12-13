import { Actor, event, state } from "./index.ts";
import { describe, expect, test } from "vite-plus/test";

describe("Any-handler emits are handled before the entered state's effect emits", () => {
  test("an any-handler emit is queued ahead of the effect emit of the state it enters", () => {
    const idle = state("idle")();
    const router = state("router")();
    const target = state("target")();
    const begin = event("BEGIN")();
    const echo = event("ECHO")();
    const note = event("NOTE")();
    const actor = Actor({
      inputs: [begin],
      internal: [echo, note],
      states: [idle, router, target],
      initial: idle,
      setup: (m) => {
        m.any().on(begin, {
          to: [router],
          handler: () => ({ state: router, emit: [echo.create()] }),
        });
        m.state(router)
          .effect({ name: "emitNote", fn: ({ emit }) => emit(note.create()) })
          .on(echo, { to: [target], handler: () => ({ state: target }) })
          .on(note, { to: [target], handler: () => ({ state: target }) });
      },
    });
    const order: string[] = [];
    actor.on("transition", {
      fn: (info) => {
        if (info.transitioned) order.push(`${info.from}->${info.to} by ${info.event.type}`);
      },
    });
    actor.send(begin.create());
    expect(order).toEqual(["idle->router by BEGIN", "router->target by ECHO"]);
  });
});
