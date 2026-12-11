/**
 * Two machines in one file with an effect of the same name in a state of the same name, armed
 * with different lengths; and a literal too large to be finite.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";

const waiting = state("waiting")();
const stopped = state("stopped")().final();
const expired = event("expired")();
const start = event("start")();
const named = state("named")();

export const slow = machine("slow", {
  create: ({ clock }) => ({
    actor: Actor({
      inputs: [start],
      internal: [expired],
      states: [waiting, stopped],
      initial: waiting,
      clock,
      setup: (m) => {
        m.state(waiting)
          .effect({
            name: "deadline",
            sends: [expired],
            fn: (input) => withTimeout(800, { input, event: () => expired.create() }),
          })
          .on(expired, { to: [stopped], handler: () => ({ state: stopped }) });
      },
    }),
  }),
});

export const fast = machine("fast", {
  create: ({ clock }) => ({
    actor: Actor({
      inputs: [start],
      internal: [expired],
      states: [waiting, stopped],
      initial: waiting,
      clock,
      setup: (m) => {
        m.state(waiting)
          .effect({
            name: "deadline",
            sends: [expired],
            fn: (input) => withTimeout(500, { input, event: () => expired.create() }),
          })
          .on(expired, { to: [stopped], handler: () => ({ state: stopped }) });
      },
    }),
  }),
});

export const huge = machine("huge", {
  create: ({ clock }) => ({
    actor: Actor({
      inputs: [start],
      internal: [expired],
      states: [named, stopped],
      initial: named,
      clock,
      setup: (m) => {
        m.state(named)
          .effect({
            name: "forever",
            sends: [expired],
            // oxlint-disable-next-line no-loss-of-precision
            fn: (input) => withTimeout(1e999, { input, event: () => expired.create() }),
          })
          .on(expired, { to: [stopped], handler: () => ({ state: stopped }) });
      },
    }),
  }),
});
