import * as collisions from "../../fixtures/timeout-collisions.ts";
import * as quiet from "../../fixtures/timeout-quiet.ts";
import * as values from "../../fixtures/machine-values.ts";
import { describe, expect, test } from "vite-plus/test";
import { validateViz, VIZ_SCHEMA_VERSION } from "@mantaq/viz";
import { annotateMachine } from "../annotate/annotate.ts";
import { Either } from "@mantaq/utils";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { inspectModule } from "../../inspect/inspect.ts";
import { join } from "node:path";
import { timeouts } from "../../fixtures/effect-timeouts.ts";
import { toViz } from "../../index.ts";
import { toVizMachine } from "../../structure/structure.ts";
import { VirtualClock } from "@mantaq/core";
import type { VizMachine } from "@mantaq/viz";

const FIXTURES = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures");

async function machinesOf(file: string, module: Record<string, unknown>) {
  const inspected = await inspectModule(join(FIXTURES, file), {
    load: () => Promise.resolve(module),
    fuzz: false,
  });
  return inspected.machines;
}

function annotated(): VizMachine {
  const { actor } = timeouts.create({ clock: VirtualClock() });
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

  test("a timer in a region is read under its local state name", () => {
    expect(effectsOf({ stateId: "timer.timing", machine })).toEqual([
      expect.objectContaining({ name: "pause", timeouts: [{ event: "expired", ms: 800 }] }),
    ]);
  });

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

  test("a length from the context, a variable options object, a widened event, and a helper in a sugar folder leave the timeout out", () => {
    for (const stateId of ["fromContext", "variable", "loose", "later", "shared"]) {
      expect(effectsOf({ stateId, machine })?.[0]).not.toHaveProperty("timeouts");
    }
  });
});

describe("effect timeouts across machines and documents", () => {
  test("two machines in one file with the same state and effect names show neither length", async () => {
    const machines = await machinesOf("timeout-collisions.ts", collisions);
    function effectOf(id: string) {
      return machines.find((found) => found.id === id)?.states.find((s) => s.id === "waiting")
        ?.effects[0];
    }
    expect(effectOf("slow")).not.toHaveProperty("timeouts");
    expect(effectOf("fast")).not.toHaveProperty("timeouts");
  });

  test("an effect that arms no timer never shows another machine's length", async () => {
    const machines = await machinesOf("timeout-quiet.ts", quiet);
    const effect = machines
      .find((found) => found.id === "quiet")
      ?.states.find((s) => s.id === "waiting")?.effects[0];
    expect(effect).toBeDefined();
    expect(effect).not.toHaveProperty("timeouts");
  });

  test("a literal too large to be finite leaves the timeout out, and the document still validates", async () => {
    const machines = await machinesOf("timeout-collisions.ts", collisions);
    const effect = machines
      .find((found) => found.id === "huge")
      ?.states.find((s) => s.id === "named")?.effects[0];
    expect(effect).not.toHaveProperty("timeouts");
    const roundTrip = JSON.parse(JSON.stringify({ schemaVersion: VIZ_SCHEMA_VERSION, machines }));
    expect(Either.isRight(validateViz(roundTrip))).toBe(true);
  });

  test("a literal length in a machine file reads 800 ms through inspectModule", async () => {
    const machines = await machinesOf("machine-values.ts", values);
    const effect = machines
      .find((found) => found.id === "deadline")
      ?.states.find((s) => s.id === "waiting")?.effects[0];
    expect(effect).toEqual({
      name: "deadline",
      sends: ["expired"],
      timeouts: [{ event: "expired", ms: 800 }],
    });
  });

  test("toViz without a source gives no timeouts key", () => {
    const { actor } = values.deadline.create({ clock: VirtualClock() });
    const machine = toViz([{ id: "deadline", actor }]).machines[0];
    const effect = machine?.states.find((s) => s.id === "waiting")?.effects[0];
    expect(effect).toEqual({ name: "deadline", sends: ["expired"] });
  });
});
