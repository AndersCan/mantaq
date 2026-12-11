/** Sends `heard` and `unheard`; only `heard` is checked by a listener. */
import { Actor, VirtualClock, event, machine, state } from "@mantaq/core";

const ready = state("ready")();

const chime = event("chime")();
const heard = event("heard")();
const unheard = event("unheard")();

export const quiet = machine("quiet", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [chime],
        outputs: [heard, unheard],
        states: [ready],
        initial: ready,
        clock,
        setup: (m) => {
          m.state(ready).on(chime, {
            to: [ready],
            handler: () => ({ state: ready, emit: [heard.create(), unheard.create()] }),
          });
        },
      }),
    };
  },
});

export const quietActor = quiet.create({ clock: VirtualClock() }).actor;

function note(): void {}

quietActor.on("output", {
  fn: (e) => {
    if (e.type === heard.type) note();
  },
});
