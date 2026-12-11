/** A handler that logs a console error, and one that throws in the page. */
import { Actor, event, machine, state } from "@mantaq/core";

const idle = state("idle")();
const noisy = event("noisy")();
const crash = event("crash")();

export const odd = machine("odd", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [noisy, crash],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle)
            .on(noisy, {
              handler: () => {
                console.error("harness-noise");
                return {};
              },
            })
            .on(crash, {
              handler: () => {
                if (typeof document === "undefined") {
                  return {};
                }
                setTimeout(() => {
                  throw new Error("harness-crash");
                }, 0);
                return {};
              },
            });
        },
      }),
    };
  },
});
