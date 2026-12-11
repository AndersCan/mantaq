import { Actor, event, state } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import { assertAllTransitionsVisited } from "./assertions.ts";
import { computeCoverage } from "./coverage.ts";
import { createTestHarness } from "./harness.ts";

function makeOwnHandlerActor() {
  const resetEvent = event("RESET")();
  const stateA = state("a")();
  const stateB = state("b")();

  const actor = Actor({
    inputs: [resetEvent],
    outputs: [],
    internal: [],
    states: [stateA, stateB],
    initial: stateA,
    setup: (machine) => {
      machine.state(stateA).on(resetEvent, { to: [stateB], handler: () => ({ state: stateB }) });
      machine.any().on(resetEvent, { to: [stateA], handler: () => ({ state: stateA }) });
    },
  });
  return { actor, resetEvent };
}

function makeNoOwnHandlerActor() {
  const goEvent = event("GO")();
  const resetEvent = event("RESET")();
  const stateA = state("a")();
  const stateC = state("c")();

  const actor = Actor({
    inputs: [goEvent, resetEvent],
    outputs: [],
    internal: [],
    states: [stateA, stateC],
    initial: stateA,
    setup: (machine) => {
      machine.state(stateA).on(goEvent, { to: [stateC], handler: () => ({ state: stateC }) });
      machine.any().on(resetEvent, { to: [stateA], handler: () => ({ state: stateA }) });
    },
  });
  return { actor, goEvent, resetEvent };
}

describe("any-edge coverage with a state's own handler", () => {
  test("RESET handled by the state's own handler does not cover the any-edge", () => {
    const { actor, resetEvent } = makeOwnHandlerActor();
    const harness = createTestHarness(actor);
    harness.send(resetEvent.create());

    expect(() => assertAllTransitionsVisited(harness.graph, { history: harness.history })).toThrow(
      /transitions not visited/,
    );
    const { uncovered } = computeCoverage(harness.graph, { history: harness.history }).transitions;
    expect(uncovered.map((edge) => edge.event)).toEqual(["RESET"]);
  });

  test("RESET from a state without its own handler covers the any-edge", () => {
    const { actor, goEvent, resetEvent } = makeNoOwnHandlerActor();
    const harness = createTestHarness(actor);
    harness.send(goEvent.create());
    harness.send(resetEvent.create());

    expect(
      computeCoverage(harness.graph, { history: harness.history }).transitions.uncovered,
    ).toEqual([]);
    expect(() =>
      assertAllTransitionsVisited(harness.graph, { history: harness.history }),
    ).not.toThrow();
  });
});
