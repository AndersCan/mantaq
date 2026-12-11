import type { Clock } from "@mantaq/core";
/** A root and a region that both handle `go`, a nested region whose output the root handles under the sub region's input name (`ping`), a region with an internal event, a throwing handler, an effect, and a nested region. */
import { Actor, machine, event, state } from "@mantaq/core";

const idle = state("idle")();
const done = state("done")();
const ready = state("ready")();
const running = state("running")();
const subA = state("a")();
const subB = state("b")();

const go = event("go")();
const boom = event("boom")();
const tick = event("tick")();
const ping = event("ping")();
const pong = event("pong")();

export const nestedRegions = machine("nestedRegions", {
  create: ({ clock, ran = [] }: { clock: Clock; ran?: string[] }) => {
    const sub = Actor({
      clock,
      inputs: [ping],
      outputs: [pong],
      states: [subA, subB],
      initial: subA,
      setup: (m) => {
        m.state(subA).on(ping, {
          to: [subB],
          handler: () => ({ state: subB, emit: [pong.create()] }),
        });
      },
    });
    const worker = Actor({
      clock,
      inputs: [go, boom],
      outputs: [ping],
      internal: [tick, pong],
      states: [ready, running],
      initial: ready,
      regions: { sub },
      setup: (m) => {
        m.state(ready)
          .on(go, { to: [running], handler: () => ({ state: running }) })
          .on(boom, {
            to: [running],
            handler: () => {
              throw new Error("worker exploded");
            },
          })
          .on(pong, {
            to: [ready],
            handler: () => ({ state: ready, emit: [ping.create()] }),
          });
        m.state(running)
          .effect({
            name: "work",
            sends: [],
            fn: () => {
              ran.push("work");
            },
          })
          .on(tick, { to: [ready], handler: () => ({ state: ready }) });
      },
    });
    return {
      actor: Actor({
        clock,
        inputs: [go],
        internal: [ping],
        states: [idle, done],
        initial: idle,
        regions: { worker },
        setup: (m) => {
          m.state(idle)
            .on(go, { to: [done], handler: () => ({ state: done }) })
            .on(ping, { to: [done], handler: () => ({ state: done }) });
        },
      }),
    };
  },
});
