import { Actor, event, state } from "@mantaq/core";

declare const prefix: `dyn-${string}`;
declare const pick: boolean;

const a = state("a")();
const dynamic = state(prefix)();
const goEvent = event("GO")();
const stopEvent = event("STOP")();
const advance = pick ? goEvent : stopEvent;

export const loopUnionEventAndState = Actor({
  inputs: [goEvent, stopEvent],
  states: [a, dynamic],
  initial: a,
  setup: (m) => {
    for (const from of [a, dynamic]) {
      m.state(from)
        /** Moves a and the dynamic state to a. */
        .on(advance, { to: [a], handler: () => ({ state: a }) });
    }
  },
});
