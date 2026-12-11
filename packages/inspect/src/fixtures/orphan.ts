import { Actor, event, machine, state } from "@mantaq/core";

/** Nothing is running. */
const idle = state("idle")();
/** Work is in progress. */
const running = state("running")();
/** A state nothing leads to. */
const orphanState = state("orphan")();
/** Work was started. */
const go = event("go")();

export const orphan = machine("orphan", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        clock,
        inputs: [go],
        states: [idle, running, orphanState],
        initial: idle,
        setup: (m) => {
          m.state(idle)
            /** The runner starts running. */
            .on(go, { to: [running], handler: () => ({ state: running }) });
          m.state(running)
            /** The runner goes idle again. */
            .on(go, { to: [idle], handler: () => ({ state: idle }) });
        },
      }),
    };
  },
});
