/** A machine whose result carries returned actors beside `.actor`: one with a context type, one without, and a non-actor. */
import { Actor, event, machine, state } from "@mantaq/core";
import type { Clock } from "@mantaq/core";

const idle = state("idle")();
const done = state("done")().final();
const advance = event("go")();

function shopOn(clock: Clock) {
  return Actor({
    clock,
    inputs: [advance],
    states: [idle, done],
    initial: idle,
    context: { page: "home" },
    setup: (m) => {
      m.state(idle).on(advance, { to: [done], handler: () => ({ state: done }) });
    },
  });
}

function cartOn(clock: Clock) {
  return Actor({
    clock,
    inputs: [advance],
    states: [idle, done],
    initial: idle,
    context: { items: 0 },
    setup: (m) => {
      m.state(idle).on(advance, { to: [done], handler: () => ({ state: done }) });
    },
  });
}

function doorOn(clock: Clock) {
  return Actor({
    clock,
    inputs: [advance],
    states: [idle, done],
    initial: idle,
    setup: (m) => {
      m.state(idle).on(advance, { to: [done], handler: () => ({ state: done }) });
    },
  });
}

export const shop = machine("shop", {
  create: ({ clock }) => ({
    actor: shopOn(clock),
    cart: cartOn(clock),
    door: doorOn(clock),
    label: "shop",
    clock,
  }),
});
