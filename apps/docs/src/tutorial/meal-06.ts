import { Actor, event, machine, state } from "@mantaq/core";

type MealContext = { plates: number };

/** The person wants food. */
const hungry = state("hungry")();
/** The person has eaten. */
const full = state("full")().final();

/** Someone puts one more plate on the table. */
const serve = event("serve")();
/** The person eats, and says what. */
const eat = event("eat")<{
  /**
   * What the person eats.
   * @example soup
   */
  food: string;
}>();

export const meal6 = machine("meal6", {
  create: () => {
    const initialContext: MealContext = { plates: 0 };
    const actor = Actor({
      inputs: [serve, eat],
      states: [hungry, full],
      initial: hungry,
      context: initialContext,
      setup: (m) => {
        m.state(hungry)
          /** One more plate is counted, and the person stays hungry. */
          .on(serve, {
            to: [],
            handler: (_event, { context }) => {
              context.set({ plates: context.get().plates + 1 });
              return {};
            },
          })
          /** Food makes a hungry person full, once a plate is on the table. */
          .on(eat, {
            to: [full],
            handler: (eating, { context }) => {
              const hasFood = eating.payload.food !== "";
              const hasPlate = context.get().plates > 0;
              if (!hasFood) return {};
              if (!hasPlate) return {};
              return { state: full };
            },
          });
      },
    });
    return { actor };
  },
});
