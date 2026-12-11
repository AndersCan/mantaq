import { Actor, event, machine, state } from "@mantaq/core";

const idle = state("idle")();
const a = state("a")();
const b = state("b")();
const c = state("c")();
const home = state("home")();
const begin = event("begin")();
const next = event("next")();
const go = event("go")();

/** a, b and c each leave on `go` to home: drawn once, from a node naming them. */
export const sharedGo = machine("sharedGo", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [begin, next, go],
      states: [idle, a, b, c, home],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(begin, { to: [a], handler: () => ({ state: a }) });
        m.state(a)
          .on(next, { to: [b], handler: () => ({ state: b }) })
          .on(go, { to: [home], handler: () => ({ state: home }) });
        m.state(b).on(go, { to: [home], handler: () => ({ state: home }) });
        m.state(c).on(go, { to: [home], handler: () => ({ state: home }) });
      },
    }),
  }),
});
