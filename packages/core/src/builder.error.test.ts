import { Actor, state, event } from "./index.ts";
import { expect, test, describe } from "vite-plus/test";

const idle = state("idle")();
const active = state("active")();
const done = state("done")();
const trigger = event("GO")();

describe("ActorBuilder registration override", () => {
  test("composing the same part twice keeps the later handler", () => {
    const actor = Actor({
      inputs: [trigger],
      states: [idle, active, done],
      initial: idle,
      setup: (m) => {
        function part(b: typeof m): void {
          b.state(idle).on(trigger, { to: [active], handler: () => ({ state: active }) });
        }
        part(m);
        part(m);
        m.state(idle).on(trigger, { to: [done], handler: () => ({ state: done }) });
      },
    });
    actor.send(trigger.create());
    expect(actor.snapshot().path[0]).toBe("done");
  });
});
