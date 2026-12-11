import { Actor, event, machine, state } from "@mantaq/core";

/** Listening, but nothing is wired up. */
const idle = state("idle")();
/** Busy with a poke. */
const busy = state("busy")();

/** Something nudged the machine. */
const poke = event("poke")();

export const deaf = machine("deaf", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        clock,
        inputs: [poke],
        states: [idle, busy],
        initial: idle,
        setup: (m) => {
          m.state(busy).on(poke, { to: [idle], handler: () => ({ state: idle }) });
        },
      }),
    };
  },
});
