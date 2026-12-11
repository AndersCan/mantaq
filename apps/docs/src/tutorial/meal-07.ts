import { Actor, event, machine, state } from "@mantaq/core";

type MealContext = { plates: number };

/** The person wants food. */
const hungry = state("hungry")();
/** The food is on the stove. */
const cooking = state("cooking")();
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
/** The person puts food on the stove. */
export const cook = event("cook")();
/** The food is ready. */
const cooked = event("cooked")();

/** Stands in for your stove. Here the food is ready at once. */
async function cookMeal(): Promise<void> {}

export const meal7 = machine("meal7", {
  create: () => {
    const initialContext: MealContext = { plates: 0 };
    const actor = Actor({
      inputs: [serve, eat, cook],
      internal: [cooked],
      states: [hungry, cooking, full],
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
          })
          /** The food goes on the stove. */
          .on(cook, { to: [cooking], handler: () => ({ state: cooking }) });
        m.state(cooking)
          /** Cooks the food and says when it is ready. */
          .effect({
            name: "cookMeal",
            sends: [cooked],
            fn: ({ signal, emit }) =>
              cookMeal().then(() => {
                if (signal.aborted) return;
                emit(cooked.create());
              }),
          })
          /** The food is ready: one more plate on the table. */
          .on(cooked, {
            to: [hungry],
            handler: (_event, { context }) => {
              context.set({ plates: context.get().plates + 1 });
              return { state: hungry };
            },
          });
      },
    });
    return { actor };
  },
});
