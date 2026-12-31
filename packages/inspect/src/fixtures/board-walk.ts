/** `loop` keeps the machine where it is; `boom` enters a state whose effect throws. */
import { Actor, event, machine, state } from "@mantaq/core";
import type { Clock } from "@mantaq/core";

const idle = state("idle")();
const on = state("on")();
const hot = state("hot")();
const ping = event("ping")();
const loop = event("loop")<{ n: number }>();
const boom = event("boom")();

export const boardWalk = machine("boardWalk", {
  create: ({ clock }) => ({
    actor: Actor({
      inputs: [ping, loop, boom],
      internal: [],
      states: [idle, on, hot],
      initial: idle,
      clock,
      setup: (m) => {
        m.state(idle).on(ping, { to: [on], handler: () => ({ state: on }) });
        m.state(on)
          .on(loop, { to: [on], handler: () => ({ state: on }) })
          .on(boom, { to: [hot], handler: () => ({ state: hot }) });
        m.state(hot).effect({
          name: "explode",
          sends: [],
          fn: () => {
            throw new Error("no fuel");
          },
        });
      },
    }),
  }),
});

const quiet = state("quiet")();
const poke = event("poke")();

/** A second machine next to the first, whose handler throws. */
export const boardPair = machine("boardPair", {
  create: ({ clock }) => {
    const helper = Actor({
      inputs: [poke],
      internal: [],
      states: [quiet],
      initial: quiet,
      clock,
      setup: (m) => {
        m.state(quiet).on(poke, {
          to: [quiet],
          handler: () => {
            throw new Error("no poke");
          },
        });
      },
    });
    return { actor: boardWalk.create({ clock }).actor, helper };
  },
});

/** Cannot be built without its `need` option. */
export const boardNeeds = machine("boardNeeds", {
  create: ({ clock, need }: { clock: Clock; need?: string }) => {
    if (need === undefined) throw new Error("need is missing");
    return boardWalk.create({ clock });
  },
});

const cooking = state("cooking")();
const serving = state("serving")();
const carrying = state("carrying")();
const cooked = event("cooked")();
const ready = event("ready")();
const served = event("served")();

/** A kitchen whose `cooked` hands the waiter a dish; a waiter with nothing to serve throws. */
export const boardRelay = machine("boardRelay", {
  create: ({ clock }) => {
    const waiter = Actor({
      inputs: [ready, served],
      internal: [],
      states: [serving, carrying],
      initial: serving,
      clock,
      setup: (m) => {
        m.state(serving)
          .on(ready, { to: [carrying], handler: () => ({ state: carrying }) })
          .on(served, {
            to: [serving],
            handler: () => {
              throw new Error("nothing to serve");
            },
          });
        m.state(carrying).on(served, { to: [serving], handler: () => ({ state: serving }) });
      },
    });
    const kitchen = Actor({
      inputs: [cooked],
      outputs: [ready],
      states: [cooking],
      initial: cooking,
      clock,
      setup: (m) => {
        m.state(cooking).on(cooked, { handler: () => ({ emit: [ready.create()] }) });
      },
    });
    kitchen.on("output", { fn: (out) => waiter.send(out as never) });
    return { actor: kitchen, waiter };
  },
});

/** A second walk whose extra region is named with `=`. */
export const boardNamed = machine("boardNamed", {
  create: ({ clock }) => ({
    actor: boardWalk.create({ clock }).actor,
    "a=b": boardWalk.create({ clock }).actor,
  }),
});
