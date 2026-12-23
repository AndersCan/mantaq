import { Actor, event, machine, state } from "@mantaq/core";
import type { ActorBuilder } from "@mantaq/core";

const idle = state("idle")();
const a = state("a")();
const done = state("done")();
const cartOpen = state("cart.open")();
const paid = state("paid")();
const start = event("go")();
const reset = event("reset")();
const pay = event("pay")();
const quote = event("quote")();
const hold = event("hold")();
const toggle = event("toggle")();
const wire = event("wire")();

const child = Actor({
  inputs: [start],
  states: [idle, done],
  initial: idle,
  setup: (m) => {
    m.state(idle).on(start, {
      to: [done],
      handler: () => ({ state: done }),
    });
  },
});

export const withRegion = Actor({
  inputs: [start],
  states: [idle, a],
  initial: idle,
  regions: { child },
  setup: (m) => {
    m.state(idle).on(start, {
      to: [a],
      handler: () => ({ state: a }),
    });
  },
});

export const twinA = Actor({
  inputs: [reset],
  states: [idle, a],
  initial: idle,
  setup: (m) => {
    m.state(idle).on(reset, {
      to: [a],
      handler: () => ({ state: a }),
    });
  },
});

export const twinB = Actor({
  inputs: [reset],
  states: [idle, a],
  initial: idle,
  setup: (m) => {
    m.state(idle).on(reset, {
      to: [a],
      handler: () => ({ state: a }),
    });
  },
});

export const shop = Actor({
  inputs: [pay],
  states: [cartOpen, paid],
  initial: cartOpen,
  setup: (m) => {
    m.state(cartOpen).on(pay, {
      to: [paid],
      handler: () => ({ state: paid }),
    });
  },
});

export const sales = Actor({
  inputs: [quote],
  states: [idle, a],
  initial: idle,
  setup: (m) => {
    const idleState = m.state(idle);
    idleState.on(quote, {
      to: [a],
      handler: () => ({ state: a }),
    });
  },
});

export const opaque = Actor({
  inputs: [hold],
  states: [idle, a],
  initial: idle,
  setup: (m) => {
    const options = { to: [a], handler: () => ({ state: a }) };
    m.state(idle).on(hold, options);
  },
});

export const lamp = machine("lamp", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [toggle],
      states: [idle, a],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(toggle, {
          to: [a],
          handler: () => ({ state: a }),
        });
      },
    }),
  }),
});

export const fan = machine("fan", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [toggle],
      states: [idle, a],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(toggle, {
          to: [a],
          handler: () => ({ state: a }),
        });
      },
    }),
  }),
});

type WireBuilder = ActorBuilder<
  readonly [typeof idle, typeof a, typeof done],
  readonly [typeof wire],
  readonly [],
  readonly [],
  Record<string, unknown>,
  undefined
>;

function wireToA(m: WireBuilder): void {
  m.state(idle).on(wire, { to: [a], handler: () => ({ state: a }) });
}

function wireToDone(m: WireBuilder): void {
  m.state(idle).on(wire, { to: [done], handler: () => ({ state: done }) });
}

export const helperA = Actor({
  inputs: [wire],
  states: [idle, a, done],
  initial: idle,
  setup: (m) => {
    wireToA(m);
  },
});

export const helperDone = Actor({
  inputs: [wire],
  states: [idle, a, done],
  initial: idle,
  setup: (m) => {
    wireToDone(m);
  },
});
