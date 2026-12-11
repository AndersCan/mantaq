import { Actor, event, machine, state } from "@mantaq/core";

const MAX = 3;

/** Nothing counted yet. */
const empty = state("empty")();
/** Between zero and the maximum. */
const counting = state("counting")();
/** The counter stopped at the maximum. */
const full = state("full")();

/** Add one, unless the counter is full. */
const increment = event("increment")();
/** Subtract one, unless the counter is empty. */
const decrement = event("decrement")();
/** Back to zero from any state. */
const reset = event("reset")();

export const counterModel = machine("counterModel", {
  create: () => ({
    actor: Actor({
      inputs: [increment, decrement, reset],
      states: [empty, counting, full],
      initial: empty,
      context: { count: 0 },
      setup: (m) => {
        m.state(empty).on(increment, {
          to: [counting],
          handler: (_event, { context }) => {
            context.set({ count: 1 });
            return { state: counting };
          },
        });
        m.state(counting)
          .on(increment, {
            to: [counting, full],
            handler: (_event, { context }) => {
              const count = context.get().count + 1;
              context.set({ count });
              return { state: count >= MAX ? full : counting };
            },
          })
          .on(decrement, {
            to: [empty, counting],
            handler: (_event, { context }) => {
              const count = context.get().count - 1;
              context.set({ count });
              return { state: count === 0 ? empty : counting };
            },
          });
        m.state(full).on(decrement, {
          to: [counting],
          handler: (_event, { context }) => {
            context.set({ count: context.get().count - 1 });
            return { state: counting };
          },
        });
        m.any().on(reset, {
          to: [empty],
          handler: (_event, { context }) => {
            context.set({ count: 0 });
            return { state: empty };
          },
        });
      },
    }),
  }),
});
