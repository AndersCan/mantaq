/**
 * Two machines in one file with an effect of the same name in a state of the same name: the first
 * arms a timer, the second arms none.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";

const waiting = state("waiting")();
const stopped = state("stopped")().final();
const expired = event("expired")();
const start = event("start")();

export const armed = machine("armed", {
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

export const quiet = machine("quiet", {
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
            fn: () => undefined,
          })
          .on(expired, { to: [stopped], handler: () => ({ state: stopped }) });
      },
    }),
  }),
});
