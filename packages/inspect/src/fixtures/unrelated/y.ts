import { Actor, event, state } from "@mantaq/core";

const idle = state("idle")();
const busy = state("busy")();
const go = event("go")();

export function yActor() {
  return Actor({
    inputs: [go],
    internal: [],
    states: [idle, busy],
    initial: idle,
    setup: (m) => {
      m.state(idle)
        /** Y starts the work. */
        .on(go, { to: [busy], handler: () => ({ state: busy }) });
    },
  });
}
