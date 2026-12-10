import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const dynamicName: string = "named at runtime";
const dynamic = state(dynamicName)();
const advance = event("GO")();
const stop = event("STOP")();

export const loopDynamicWithAny = Actor({
  inputs: [advance, stop],
  states: [a, dynamic],
  initial: a,
  setup: (m) => {
    m.any()
      /** Stops from any state. */
      .on(stop, { to: [a], handler: () => ({ state: a }) });
    for (const from of [dynamic]) {
      m.state(from)
        /** Moves the runtime state to a. */
        .on(advance, { to: [a], handler: () => ({ state: a }) });
    }
  },
});
