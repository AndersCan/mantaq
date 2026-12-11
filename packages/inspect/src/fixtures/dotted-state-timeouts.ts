/**
 * Two states in one machine with an effect of the same name, armed the same way: one whose
 * name has no dot and one whose name has a dot.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";

const waiting = state("waiting")();
const dotted = state("wait.ing")();
const stopped = state("stopped")().final();
const expired = event("expired")();
const start = event("start")();

export const dottedDeadline = machine("dotted-deadline", {
  create: ({ clock }) => ({
    actor: Actor({
      inputs: [start],
      internal: [expired],
      states: [waiting, dotted, stopped],
      initial: waiting,
      clock,
      setup: (m) => {
        m.state(waiting)
          .effect({
            name: "deadline",
            sends: [expired],
            fn: (input) => withTimeout(800, { input, event: () => expired.create() }),
          })
          .on(start, { to: [dotted], handler: () => ({ state: dotted }) });
        m.state(dotted)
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
