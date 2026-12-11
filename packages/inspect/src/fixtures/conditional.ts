import { Actor, event, machine, state } from "@mantaq/core";

const idle = state("idle")();
const approved = state("approved")();
const rejected = state("rejected")();
const review = event("review")<{ amount: number }>();

/** Target depends on payload, so the synthetic traversal cannot determine it. */
export const conditional = machine("conditional", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        clock,
        inputs: [review],
        states: [idle, approved, rejected],
        initial: idle,
        setup: (m) => {
          m.state(idle).on(review, {
            to: [approved, rejected],
            handler: (e) => ({ state: (e.payload?.amount ?? 0) > 100 ? rejected : approved }),
          });
        },
      }),
    };
  },
});
