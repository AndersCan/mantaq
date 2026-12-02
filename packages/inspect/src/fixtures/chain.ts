import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const b = state("b")();
const advance = event("GO")();
const halt = event("STOP")();
const stay = { handler: () => ({}) };

export const chain = Actor({
  inputs: [advance, halt],
  states: [a, b],
  initial: a,
  setup: (m) => {
    m.state(a)
      /** Goes on to b. */
      .on(advance, { to: [b], handler: () => ({ state: b }) })
      /** Stops and stays. */
      .on(halt, { handler: () => ({}) })
      /** Works while a runs. */
      .effect({ name: "work", fn: () => undefined });
    /** Back to a from b. */
    m.state(b)
      .on(advance, { to: [a], handler: () => ({ state: a }) })
      .on(halt, {
        ...stay,
        to: [a],
        // the spread has the handler
      });
    m.any()
      /** Any state: halt. */
      .on(halt, { handler: () => ({}) });
    m.state(a).on(halt, stay);
  },
});

export function watch(): void {
  const observer = Actor({ inputs: [advance], states: [a], initial: a, setup: () => {} });
  observer.on("transition", { fn: () => undefined });
}
