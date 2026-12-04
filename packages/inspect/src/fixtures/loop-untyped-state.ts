import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const untyped = JSON.parse('"b"');
const advance = event("GO")();

export const loopUntypedState = Actor({
  inputs: [advance],
  states: [a],
  initial: a,
  setup: (m) => {
    for (const from of [a, untyped]) {
      m.state(from)
        /** Moves a and the untyped state to a. */
        .on(advance, { to: [a], handler: () => ({ state: a }) });
    }
  },
});
