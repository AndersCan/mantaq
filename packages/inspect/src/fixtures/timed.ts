/** A factory with an 800 ms deadline: `start` waits, the timer sends `expired`, which ends in `error`. */
import { Actor, event, machine, state } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";

const idle = state("idle")();
const waiting = state("waiting")();
const error = state("error")();
const start = event("start")();
const expired = event("expired")();

export const timed = machine("timed", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [start],
        internal: [expired],
        states: [idle, waiting, error],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(start, { to: [waiting], handler: () => ({ state: waiting }) });
          m.state(waiting)
            .effect({
              name: "deadline",
              sends: [expired],
              fn: (input) => withTimeout(800, { input, event: () => expired.create() }),
            })
            .on(expired, { to: [error], handler: () => ({ state: error }) });
        },
      }),
    };
  },
});
