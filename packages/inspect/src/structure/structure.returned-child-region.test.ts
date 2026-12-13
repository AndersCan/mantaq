import { Actor, state, VirtualClock } from "@mantaq/core";
import { expect, test } from "vite-plus/test";
import { toViz } from "./structure.ts";

test("a returned child is drawn as a region even when its states have dotted names", () => {
  const clock = VirtualClock();
  const idle = state("idle")();
  const ready = state("ready.now")();
  const root = Actor({
    inputs: [],
    internal: [],
    states: [idle],
    initial: idle,
    clock,
    setup: () => {},
  });
  const stock = Actor({
    inputs: [],
    internal: [],
    states: [ready],
    initial: ready,
    clock,
    setup: () => {},
  });
  const made = { actor: root, stock };
  const machine = toViz([{ id: "root", actor: root, made }]).machines[0];
  expect({ actors: machine?.actors, regions: machine?.regions }).toEqual({
    actors: ["stock"],
    regions: ["stock", "stock.ready"],
  });
});
