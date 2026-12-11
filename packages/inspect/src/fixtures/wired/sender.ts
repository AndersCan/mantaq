/** Sends `handedOver` and `other`; the wiring in wire.ts listens to it. */
import { Actor, VirtualClock, event, machine, state } from "@mantaq/core";

const ready = state("ready")();
const done = state("done")().final();

const go = event("go")();
const handedOver = event("handedOver")();
const other = event("other")();

export const sender = machine("sender", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [go],
        outputs: [handedOver, other],
        states: [ready, done],
        initial: ready,
        clock,
        setup: (m) => {
          m.state(ready).on(go, {
            to: [done],
            handler: () => ({ state: done, emit: [handedOver.create()] }),
          });
        },
      }),
    };
  },
});

export const senderActor = sender.create({ clock: VirtualClock() }).actor;
