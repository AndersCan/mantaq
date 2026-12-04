import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const dynamicName: string = "named at runtime";
const dynamic = state(dynamicName)();
const advance = event("GO")();

export const loopDynamicState = Actor({
  inputs: [advance],
  states: [a, dynamic],
  initial: a,
  setup: (m) => {
    for (const from of [a, dynamic]) {
      m.state(from)
        /** Moves a and the runtime state to a. */
        .on(advance, { to: [a], handler: () => ({ state: a }) });
    }
  },
});
