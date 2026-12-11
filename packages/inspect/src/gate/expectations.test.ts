import type { deadline } from "../fixtures/machine-values.ts";
import { VirtualClock } from "@mantaq/core";
import { machineFindings } from "@mantaq/viz";
import type { VizStep } from "@mantaq/viz";
import { describe, expect, expectTypeOf, test } from "vite-plus/test";
import { checkExpectations, matches, printPattern } from "./expectations.ts";
import type { Expectations } from "./expectations.ts";
import { chained as chainedMachine } from "../fixtures/chained.ts";
import type { checkout } from "../fixtures/checkout.ts";
import { expected, expectedExpectations } from "../fixtures/expected.ts";
import { throwing } from "../fixtures/throwing.ts";
import { fuzz } from "../fuzz/fuzz.ts";
import { execute } from "../fuzz/run.ts";
import type { FuzzTarget } from "../fuzz/run.ts";
import { expectNoDesignErrors } from "./gate.ts";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { inspect, inspectModule } from "../inspect/inspect.ts";
import { join } from "node:path";

const EXPECTED = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/expected.ts");

function target(expectations: unknown = expectedExpectations.states): FuzzTarget {
  const checked = checkExpectations(expectations, ["idle", "counting", "done"]).checked;
  return {
    id: "expected",
    create: () => {
      const clock = VirtualClock();
      return { actor: expected.create({ clock }).actor, clock };
    },
    expectations: checked,
  };
}

describe("matches", () => {
  test("listed keys must match, others are ignored", () => {
    expect(matches({ address: "" }, { email: "x", address: "" })).toBe(true);
    expect(matches({ address: "" }, { address: "a" })).toBe(false);
    expect(matches({ basicInfo: { email: "" } }, { basicInfo: { email: "", name: "n" } })).toBe(
      true,
    );
  });

  test("undefined means the key is not set", () => {
    expect(matches({ shippingAddress: undefined }, { basicInfo: {} })).toBe(true);
    expect(matches({ shippingAddress: undefined }, { shippingAddress: {} })).toBe(false);
  });

  test("arrays and values are compared exactly", () => {
    expect(matches({ items: [] }, { items: [1] })).toBe(false);
    expect(matches({ items: [{ a: 1 }] }, { items: [{ a: 1, b: 2 }] })).toBe(false);
    expect(matches({ items: [{ a: 1 }] }, { items: [{ a: 1 }] })).toBe(true);
    expect(matches({ count: 3 }, { count: "3" })).toBe(false);
  });

  test("an empty pattern matches any context", () => {
    expect(matches({}, null)).toBe(true);
    expect(matches({}, { a: 1 })).toBe(true);
    expect(matches({ a: 1 }, null)).toBe(false);
  });

  test("prints JSON, with undefined spelled out", () => {
    expect(printPattern({ shippingAddress: undefined })).toBe('{"shippingAddress":undefined}');
    expect(printPattern({ a: { b: [1, "x"] } })).toBe('{"a":{"b":[1,"x"]}}');
  });
});

describe("checkExpectations", () => {
  const states = ["idle", "counting", "done"];

  test("orders by state, neverSee before mustSee, then as written", () => {
    const { checked, warnings } = checkExpectations(
      {
        done: { mustSee: [{ count: 1 }] },
        counting: { mustSee: [{ count: 5 }], neverSee: [{ count: 1 }, { count: 2 }] },
      },
      states,
    );
    expect(warnings).toEqual([]);
    expect(checked.map((each) => each.feature)).toEqual([
      "never:counting:0",
      "never:counting:1",
      "must:counting:0",
      "must:done:0",
    ]);
    expect(checked[0]?.text).toBe('{"count":1}');
  });

  test("nothing written: nothing to check", () => {
    expect(checkExpectations(undefined, states)).toEqual({ checked: [], warnings: [] });
  });
});

describe("fuzz with expectations", () => {
  test("the never-see is reported with shrunk steps that reach it", () => {
    const run = target();
    const result = fuzz(run, { seed: 1, iterations: 500 });
    const hit = result.failedExpectations.find((each) => each.kind === "neverSee");
    expect(hit?.state).toBe("counting");
    expect(hit?.match).toBe('{"count":3}');
    const steps = hit?.steps ?? [];
    expect(steps.map((step) => (step.kind === "event" ? step.event : "advance"))).toEqual([
      "begin",
      "bump",
      "bump",
      "bump",
    ]);
    const trace = execute(run, steps);
    expect(trace.visited.at(-1)).toBe("counting");
    expect(trace.observations.at(-1)?.context).toMatchObject({ count: 3 });
  });

  test("the must-see nobody reaches has no steps and says so", () => {
    const result = fuzz(target(), { seed: 1, iterations: 500 });
    expect(result.failedExpectations.find((each) => each.kind === "mustSee")).toEqual({
      kind: "mustSee",
      state: "counting",
      match: '{"count":-1}',
      steps: null,
    });
  });

  test("every rule is listed with whether it held", () => {
    const broken = fuzz(target(), { seed: 1, iterations: 500 });
    expect(broken.expectations).toEqual([
      { kind: "neverSee", state: "counting", match: '{"count":3}', held: false },
      { kind: "mustSee", state: "counting", match: '{"count":-1}', held: false },
    ]);
    const held = fuzz(
      target({ counting: { neverSee: [{ count: -5 }], mustSee: [{ count: 2 }] } }),
      {
        seed: 1,
        iterations: 500,
      },
    );
    expect(held.expectations.map((each) => each.held)).toEqual([true, true]);
    expect(held.failedExpectations).toEqual([]);
  });

  test("a must-see that is reached passes", () => {
    const result = fuzz(target({ counting: { mustSee: [{ count: 2 }] } }), {
      seed: 1,
      iterations: 500,
    });
    expect(result.failedExpectations).toEqual([]);
  });

  test("the initial context counts", () => {
    const result = fuzz(target({ idle: { neverSee: [{ count: 0 }] } }), {
      seed: 1,
      iterations: 10,
    });
    expect(result.failedExpectations).toMatchObject([
      { kind: "neverSee", state: "idle", steps: [] },
    ]);
  });

  test("same seed, same result", () => {
    const first = fuzz(target(), { seed: 7, iterations: 300 });
    const second = fuzz(target(), { seed: 7, iterations: 300 });
    expect(second.failedExpectations).toEqual(first.failedExpectations);
    expect(second.corpus).toEqual(first.corpus);
  });

  test("without expectations the result is the one fuzzing gave before", () => {
    const plain = { ...target(), expectations: undefined };
    const empty = { ...target(), expectations: [] };
    const first = fuzz(plain, { seed: 3, iterations: 300 });
    const second = fuzz(empty, { seed: 3, iterations: 300 });
    expect(first.failedExpectations).toEqual([]);
    expect(first.expectations).toEqual([]);
    expect(second.corpus).toEqual(first.corpus);
    expect(second.errors).toEqual(first.errors);
    expect([...second.firstHit]).toEqual([...first.firstHit]);
  });
});

describe("expectations during a step", () => {
  const chained = (expectations: unknown): FuzzTarget => ({
    id: "chained",
    create: () => {
      const clock = VirtualClock();
      return { actor: chainedMachine.create({ clock }).actor, clock };
    },
    expectations: checkExpectations(expectations, ["idle", "first", "second", "last"]).checked,
  });
  const steps: VizStep[] = [
    { kind: "event", event: "start", payload: null },
    { kind: "advance", ms: 1000 },
  ];

  test("a must-see in a state passed through inside one step is hit", () => {
    const trace = execute(chained({ second: { mustSee: [{ phase: 1 }] } }), steps);
    expect(trace.visited).toEqual(["idle", "first", "second", "last"]);
    expect(trace.features).toContain("must:second:0");
  });

  test("a never-see only visible mid-step is hit", () => {
    const trace = execute(chained({ second: { neverSee: [{ phase: 1 }] } }), steps);
    expect(trace.features).toContain("never:second:0");
  });

  test("the state a step ends in is checked too", () => {
    const trace = execute(chained({ last: { neverSee: [{ phase: 2 }] } }), steps);
    expect(trace.features).toContain("never:last:0");
  });

  test("a state inside a region is unknown to expectations", () => {
    const { warnings } = checkExpectations({ nested: { neverSee: [{ a: 1 }] } }, ["idle"]);
    expect(warnings).toEqual(['expectations for unknown state "nested" ignored']);
  });
});

const NO_SOURCE =
  "fuzz sent tag without a payload and the machine read note. Pass `source` (samples from the event types) or `payloads` with a sample for tag.";

describe("inspect with expectations", () => {
  test("the findings show up on the machine", () => {
    const { machine, warnings } = inspect({
      machine: expected,
      expectations: expectedExpectations,
      fuzz: { iterations: 500 },
    });
    expect(warnings).toEqual([NO_SOURCE]);
    expect(machineFindings(machine).map((each) => each.kind)).toEqual(["neverSee", "mustSee"]);
  });

  test("fuzzing off: warns and finds nothing", () => {
    const { machine, warnings } = inspect({
      machine: expected,
      expectations: expectedExpectations,
      fuzz: false,
    });
    expect(warnings).toEqual(["expectations not checked: fuzzing is off"]);
    expect(machineFindings(machine)).toEqual([]);
  });

  test("a bad entry is ignored with a warning, the rest still checked", () => {
    const { warnings, machine } = inspect({
      machine: expected,
      expectations: {
        machine: "expected",
        states: JSON.parse('{"counting":{"neverSee":[{"count":3}],"neverse":[]},"paymnt":{}}'),
      },
      fuzz: { iterations: 500 },
    });
    expect(warnings).toEqual([
      'expectations for unknown state "paymnt" ignored',
      'expectations for counting: unknown field "neverse" ignored (use neverSee or mustSee)',
      NO_SOURCE,
    ]);
    expect(machineFindings(machine).map((each) => each.kind)).toEqual(["neverSee"]);
  });

  test("the module lookup finds the export whose `machine` names the id", async () => {
    const result = await inspectModule(EXPECTED, {
      load: async (file) => import(file),
      fuzz: { iterations: 500 },
    });
    expect(result.warnings).toEqual([]);
    expect(machineFindings(result.machines[0]!).map((each) => each.kind)).toEqual([
      "neverSee",
      "mustSee",
      "vagueName",
      "vagueName",
    ]);
  });

  test("the export may have any name: `machine` ties it to its machine", async () => {
    const result = await inspectModule(EXPECTED, {
      load: async (file) => {
        const { expectedExpectations: _named, ...rest } = await import(file);
        return { ...rest, anyName: _named };
      },
      fuzz: { iterations: 500 },
    });
    expect(machineFindings(result.machines[0]!).map((each) => each.kind)).toContain("neverSee");
  });

  test("an export naming a machine the file lacks is not applied", async () => {
    const result = await inspectModule(EXPECTED, {
      load: async (file) => {
        const { expectedExpectations: named, ...rest } = await import(file);
        return { ...rest, other: { ...named, machine: "someoneElse" } };
      },
      fuzz: { iterations: 500 },
    });
    expect(machineFindings(result.machines[0]!).map((each) => each.kind)).not.toContain("neverSee");
  });
});

describe("expectNoDesignErrors with expectations", () => {
  test("lists the never-see with the events that reach it", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: expected,
        expectations: { machine: "expected", states: { counting: { neverSee: [{ count: 3 }] } } },
        fuzz: { iterations: 500 },
      }),
    ).toThrow(
      'expected has 1 design error:\n  - counting was reached with {"count":3}. The expectations block says counting must never see {"count":3}, and a fuzz run got there. Reject that input in the handler that leads to counting, or change the expectation.\n    after: begin → bump → bump → bump',
    );
  });

  test("a must-see miss says how many runs looked", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: expected,
        expectations: { machine: "expected", states: { counting: { mustSee: [{ count: -1 }] } } },
        fuzz: { iterations: 200 },
      }),
    ).toThrow(
      'counting was never reached with {"count":-1}. The expectations block says some run must reach counting with {"count":-1}, and none of 200 fuzz runs did.',
    );
  });

  test("a handler error gets its after: line too", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: throwing,
        payloads: { pick: [{ side: "a" }, { side: "b" }] },
      }),
    ).toThrow(/- pick in idle throws[^\n]*\n {4}after: pick \{"side":"b"\}/);
  });
});

describe("Expectations type", () => {
  test("is keyed by the machine's states and typed by its context", () => {
    type Checkout = Expectations<typeof checkout>;
    expectTypeOf<{
      machine: "checkout";
      states: { payment: { neverSee: [{ orderId: string }] } };
    }>().toExtend<Checkout>();
    expectTypeOf<{
      machine: "checkout";
      states: { payment: { neverSee: [{ orderId: undefined }] } };
    }>().toExtend<Checkout>();
    expectTypeOf<{ machine: "checkout"; states: { paymnt: object } }>().not.toExtend<Checkout>();
    expectTypeOf<{
      machine: "checkout";
      states: { payment: { neverSee: [{ orderId: number }] } };
    }>().not.toExtend<Checkout>();
    expectTypeOf<{ machine: "checkout"; states: { __error: object } }>().not.toExtend<Checkout>();
    expectTypeOf<{ machine: "other"; states: object }>().not.toExtend<Checkout>();
  });
});

describe("Expectations type: machine(...) values", () => {
  test("Expectations<typeof m> is keyed by the machine's states, not never", () => {
    type Deadline = Expectations<typeof deadline>;
    expectTypeOf<Deadline>().not.toBeNever();
    expectTypeOf<{
      machine: "deadline";
      states: { error: { neverSee: [object] } };
    }>().toExtend<Deadline>();
    expectTypeOf<{ machine: "deadline"; states: { eror: object } }>().not.toExtend<Deadline>();
  });
});
