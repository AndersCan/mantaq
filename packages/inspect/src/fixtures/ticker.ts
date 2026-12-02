/** A counter whose 1000 ms timer re-enters its own state, so a tick played twice arms another. */
import { Actor, event, machine, state } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";

const idle = state("idle")();
const counting = state("counting")();
const start = event("start")();
const ticked = event("ticked")();

export const ticker = machine("ticker", {
  create: ({ clock }) =>
    Actor({
      inputs: [start],
      internal: [ticked],
      states: [idle, counting],
      initial: idle,
      clock,
      setup: (m) => {
        m.on(idle, { event: start, to: [counting], handler: () => ({ state: counting }) });
        m.on(counting, { event: ticked, to: [counting], handler: () => ({ state: counting }) });
        m.effect(counting, {
          name: "tick",
          sends: [ticked],
          fn: (input) => withTimeout(1000, { input, event: () => ticked.create() }),
        });
      },
    }),
});
