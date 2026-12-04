import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const advance = event("GO")();
const options = { to: [a], handler: () => ({ state: a }) };

export const loopOptionsVariable = Actor({
  inputs: [advance],
  states: [a],
  initial: a,
  setup: (m) => {
    for (const from of [a]) {
      m.state(from)
        /** Moves a to a, with options held in a variable. */
        .on(advance, options);
    }
  },
});
