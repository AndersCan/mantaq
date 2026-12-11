/** Leading JSDoc on states, events and handlers; some declarations stay bare. */
import { Actor, event, machine, state } from "@mantaq/core";

/**
 * Waiting for the visitor.
 * Shows the welcome screen.
 */
const waiting = state("waiting")();
const done = state("done")();
const idle = state("idle")();

/** The visitor pressed start. */
const start = event("start")();
const finish = event("finish")();
const again = event("again")();
const more = event("more")();
const last = event("last")();

export const documented = machine("documented", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [start, finish, again, more, last],
        states: [waiting, done, idle],
        initial: waiting,
        clock,
        setup: (m) => {
          m.state(waiting)
            /**
             * Starting moves on.
             *
             * Nothing is saved yet.
             */
            .on(start, { to: [done], handler: () => ({ state: done }) })
            /** Greets the visitor. */
            .effect({ name: "greet", fn: () => undefined })
            /** Plays a chime. */
            .effect({ name: "chime", fn: () => undefined });
          m.state(done)
            .effect({ name: "tidy", fn: () => undefined })
            /** First of the chain, see {@link waiting}. */
            .on(again, { to: [waiting], handler: () => ({ state: waiting }) })
            /**
             * Second of the chain.
             * @param event ignored
             */
            .on(more, { to: [waiting], handler: () => ({ state: waiting }) })
            .on(last, { to: [waiting], handler: () => ({ state: waiting }) });
          m.state(idle)
            /** Counts the hours. */
            .effect({ name: "tick", fn: () => undefined })
            /** Rings the bell. */
            .effect({ name: "bell", fn: () => undefined });
          m.any().on(finish, { to: [done], handler: () => ({ state: done }) });
        },
      }),
    };
  },
});
