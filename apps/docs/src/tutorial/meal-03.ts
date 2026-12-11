import { Actor, event, machine, state } from "@mantaq/core";

/** The person wants food. */
const hungry = state("hungry")();
/** The person has eaten. */
const full = state("full")();

/** The person eats, and says what. */
const eat = event("eat")<{
  /**
   * What the person eats.
   * @example soup
   */
  food: string;
}>();

export const meal3 = machine("meal3", {
  create: () => {
    const actor = Actor({
      inputs: [eat],
      states: [hungry, full],
      initial: hungry,
      setup: (m) => {
        m.state(hungry)
          /** Food makes a hungry person full. */
          .on(eat, {
            to: [full],
            handler: (eating) => {
              if (eating.payload.food === "") return {};
              return { state: full };
            },
          });
      },
    });
    return { actor };
  },
});
