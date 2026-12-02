import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const b = state("b")();
const c = state("c")();
const advance = event("GO")();

export const anyTwice = Actor({
  inputs: [advance],
  states: [a, b, c],
  initial: a,
  setup: (m) => {
    m.any()
      /** Goes to b. */
      .on(advance, { to: [b], handler: () => ({ state: b }) })
      /** Goes to c instead: this one runs. */
      .on(advance, { to: [c], handler: () => ({ state: c }) });
  },
});
