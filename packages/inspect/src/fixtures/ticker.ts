/** A counter whose 1000 ms timer re-enters its own state, so a tick played twice arms another. */
import { Actor, event, machine, state } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";

const idle = state("idle")();
const counting = state("counting")();
const start = event("start")();
const ticked = event("ticked")();

export const ticker = machine("ticker", {
  create: ({ clock }) => ({
    actor: Actor({
      inputs: [start],
      internal: [ticked],
      states: [idle, counting],
      initial: idle,
      clock,
      setup: (m) => {
        m.state(idle).on(start, { to: [counting], handler: () => ({ state: counting }) });
        m.state(counting)
          .on(ticked, { to: [counting], handler: () => ({ state: counting }) })
          .effect({
            name: "tick",
            sends: [ticked],
            fn: (input) => withTimeout(1000, { input, event: () => ticked.create() }),
          });
      },
    }),
  }),
});
