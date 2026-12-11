/** `idle` takes an input `zap` and an internal `apply`: group order is not name order. */
import { Actor, event, machine, state } from "@mantaq/core";

const idle = state("idle")();
const done = state("done")().final();
const zap = event("zap")();
const apply = event("apply")();

export const offersOrder = machine("offersOrder", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [zap],
        internal: [apply],
        states: [idle, done],
        initial: idle,
        clock,
        context: {},
        setup: (m) => {
          m.state(idle)
            .on(zap, { to: [done], handler: () => ({ state: done }) })
            .on(apply, { to: [done], handler: () => ({ state: done }) });
        },
      }),
    };
  },
});
