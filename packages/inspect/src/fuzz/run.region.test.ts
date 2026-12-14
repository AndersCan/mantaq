import { Actor, event, machine, state, VirtualClock } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import { otherActorsOf, regionActors } from "@mantaq/watch/internal";
import { inspect } from "../inspect/inspect.ts";

const screen = state("screen")();
const idle = state("idle")();
const start = event("start")();

const shop = machine("shop", {
  create: ({ clock }) => {
    const stock = Actor({
      clock,
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    const root = Actor({
      clock,
      inputs: [start],
      states: [screen],
      initial: screen,
      regions: { stock },
      setup: () => {},
    });
    const child = Actor({
      clock,
      inputs: [],
      states: [idle],
      initial: idle,
      setup: () => {},
    });
    return { actor: root, stock: child };
  },
});

describe("a child named like a region", () => {
  test("is left out of the other actors, because the region keeps its name", () => {
    const made = shop.create({ clock: VirtualClock() });
    expect(Object.keys(otherActorsOf(made, made.actor))).toEqual([]);
    expect(regionActors(made.actor).map((each) => each.path)).toEqual(["stock"]);
  });

  test("is reported as a warning that it is not drawn", () => {
    const { warnings } = inspect({ machine: shop, fuzz: false });
    expect(warnings).toEqual([
      "stock: the factory returns an actor under a region's name, so it is not drawn. Rename one of them.",
    ]);
  });
});
