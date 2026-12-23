/** Machines whose outputs app.ts listens to in the shapes the wire scan must read. */
import { Actor, event, machine, state } from "@mantaq/core";

const ready = state("ready")();
const order = event("order")();
const count = event("count")();
const fill = event("fill")();
export const mail = event("mail")();
export const paid = event("paid")();
export const shipped = event("shipped")();
export const refused = event("refused")();
export const counted = event("counted")();
export const missing = event("missing")();
export const full = event("full")();
export const drained = event("drained")();

export const orders = machine("orders", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [order],
      outputs: [paid, shipped, refused],
      states: [ready],
      initial: ready,
      setup: (m) => {
        m.state(ready).on(order, { handler: () => ({ emit: [paid.create()] }) });
      },
    }),
  }),
});

export const stock = machine("stock", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [count],
      outputs: [counted, missing],
      states: [ready],
      initial: ready,
      setup: (m) => {
        m.state(ready).on(count, { handler: () => ({ emit: [counted.create()] }) });
      },
    }),
  }),
});

export const depot = machine("depot", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [fill],
      outputs: [full, drained],
      states: [ready],
      initial: ready,
      setup: (m) => {
        m.state(ready).on(fill, { handler: () => ({ emit: [full.create()] }) });
      },
    }),
  }),
});

export const mailer = machine("mailer", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [mail],
      states: [ready],
      initial: ready,
      setup: (m) => {
        m.state(ready).on(mail, { handler: () => ({}) });
      },
    }),
  }),
});
