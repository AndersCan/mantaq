/** A machine whose one `@group` tag breaks the name rule, so the state is drawn alone. */
import { Actor, event, machine, state } from "@mantaq/core";

/** The order waits. @group pay.ment */
const waiting = state("waiting")();
/** The order is done. */
const done = state("done")().final();

/** The buyer paid. */
const paid = event("paid")();

export const groupedRefused = machine("grouped-refused", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [paid],
        states: [waiting, done],
        initial: waiting,
        clock,
        setup: (m) => {
          m.state(waiting)
            /** Paying ends the order. */
            .on(paid, { to: [done], handler: () => ({ state: done }) });
        },
      }),
    };
  },
});
