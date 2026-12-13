import { Actor, event, machine, state } from "@mantaq/core";

/** A plain machine; the CLI tests make loading this file fail through the injected `load`. */
const idle = state("idle")();
const pinged = event("pinged")();

export const broken = machine("broken", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [pinged],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(pinged, { to: [idle], handler: () => ({ state: idle }) });
      },
    }),
  }),
});
