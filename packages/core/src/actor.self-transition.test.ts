import { Actor, event, state } from "./index.ts";
import { describe, expect, test } from "vite-plus/test";

describe("self-transition with a new payload", () => {
  test("emits change when the payload changes", () => {
    const counting = state("counting")<{ count: number }>();
    const increment = event("INCREMENT")();
    const actor = Actor({
      inputs: [increment],
      states: [counting],
      initial: counting.create({ count: 0 }),
      setup: (machine) => {
        machine.state(counting).on(increment, {
          to: [counting],
          handler: (_event, { state: current }) => ({
            state: counting.create({ count: current.payload.count + 1 }),
          }),
        });
      },
    });
    const seen: unknown[] = [];
    actor.on("change", { fn: (snapshot) => seen.push(snapshot.payload) });
    actor.send(increment.create());
    expect(actor.snapshot().payload).toEqual({ count: 1 });
    expect(seen).toEqual([{ count: 0 }, { count: 1 }]);
  });
});
