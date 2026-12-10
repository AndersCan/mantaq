import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const b = state("b")();
const c = state("c")();
const advance = event("GO")();

export const loopAsConstStates = Actor({
  inputs: [advance],
  states: [a, b, c],
  initial: a,
  setup: (m) => {
    for (const from of [a, b] as const) {
      m.state(from)
        /** Moves a and b to c. */
        .on(advance, { to: [c], handler: () => ({ state: c }) });
    }
    for (const from of [c] as const) {
      m.state(from)
        /** Moves c back to a. */
        .on(advance, { to: [a], handler: () => ({ state: a }) });
    }
  },
});
