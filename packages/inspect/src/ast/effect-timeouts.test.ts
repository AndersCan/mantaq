import { describe, expect, test } from "vite-plus/test";
import { annotateMachine } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../examples.ts";
import { join } from "node:path";
import { timeouts } from "../fixtures/effect-timeouts.ts";
import { toVizMachine } from "../structure.ts";
import { VirtualClock } from "@mantaq/core";
import type { VizMachine } from "@mantaq/viz";

const FIXTURES = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures");

function annotated(): VizMachine {
  const actor = timeouts.create({ clock: VirtualClock() });
  return annotateMachine(toVizMachine({ id: "effect-timeouts", actor }), {
    file: join(FIXTURES, "effect-timeouts.ts"),
    root: EXAMPLE_ROOT,
  });
}

interface StateEffects {
  stateId: string;
  machine: VizMachine;
}

function effectsOf(options: StateEffects) {
  return options.machine.states.find((state) => state.id === options.stateId)?.effects;
}

describe("effect timeouts read from source", () => {
  const machine = annotated();

  test("a literal length, a const of one, and two events in source order", () => {
    expect(effectsOf({ stateId: "literal", machine })).toEqual([
      expect.objectContaining({ name: "fixed", timeouts: [{ event: "expired", ms: 800 }] }),
    ]);
    expect(effectsOf({ stateId: "constant", machine })).toEqual([
      expect.objectContaining({ name: "deadline", timeouts: [{ event: "expired", ms: 900000 }] }),
    ]);
    expect(effectsOf({ stateId: "zero", machine })).toEqual([
      expect.objectContaining({ name: "instant", timeouts: [{ event: "expired", ms: 0 }] }),
    ]);
    expect(effectsOf({ stateId: "mixed", machine })).toEqual([
      expect.objectContaining({
        name: "both",
        timeouts: [
          { event: "expired", ms: 800 },
          { event: "tooSlow", ms: 2000 },
        ],
      }),
    ]);
  });

  test("two lengths for one event leave that event out", () => {
    expect(effectsOf({ stateId: "twice", machine })?.[0]).not.toHaveProperty("timeouts");
  });

  test("a negative length and a helper outside the effect's options leave the timeout out", () => {
    expect(effectsOf({ stateId: "negative", machine })?.[0]).not.toHaveProperty("timeouts");
    expect(effectsOf({ stateId: "helper", machine })?.[0]).not.toHaveProperty("timeouts");
  });

  test("a zero length is kept; a computed length and a local function of the same name leave the timeout out", () => {
    const omitted = [
      expect.objectContaining({ name: "sum" }),
      expect.objectContaining({ name: "mine" }),
    ];
    expect(effectsOf({ stateId: "computed", machine })).toEqual([omitted[0]]);
    expect(effectsOf({ stateId: "local", machine })).toEqual([omitted[1]]);
    expect(effectsOf({ stateId: "computed", machine })?.[0]).not.toHaveProperty("timeouts");
    expect(effectsOf({ stateId: "local", machine })?.[0]).not.toHaveProperty("timeouts");
  });
});
