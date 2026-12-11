import { Actor, event, machine, state } from "@mantaq/core";

/** Waiting for a tap. */
const idle = state("idle")();

/** Something tapped the machine. */
const tap = event("tap")();

export const stay = machine("stay", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        clock,
        inputs: [tap],
        states: [idle],
        initial: idle,
        setup: (m) => {
          m.state(idle).on(tap, { to: [idle], handler: () => ({ state: idle }) });
        },
      }),
    };
  },
});
