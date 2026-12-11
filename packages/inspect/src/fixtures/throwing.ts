/** A handler that throws on a payload the type allows: fuzzing reports it as an error. */
import { Actor, event, machine, state } from "@mantaq/core";

const idle = state("idle")();
const picked = state("picked")();

const pick = event("pick")<{ side: "a" | "b" }>();

export const throwing = machine("throwing", {
  create: ({ clock }) => {
    const routes: Record<string, { next: typeof picked }> = { a: { next: picked } };
    return {
      actor: Actor({
        inputs: [pick],
        internal: [],
        states: [idle, picked],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).on(pick, {
            to: [picked],
            handler: (e) => ({ state: routes[e.payload.side]!.next }),
          });
          m.state(picked).on(pick, { to: [idle], handler: () => ({ state: idle }) });
        },
      }),
    };
  },
});
