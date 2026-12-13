import { Actor, event, state } from "@mantaq/core";
import { buildGraph, createHistory } from "@mantaq/traversal";
import { describe, expect, test } from "vite-plus/test";
import { assertAllTransitionsVisited } from "./assertions.ts";
import { computeCoverage } from "./coverage.ts";
import { createTestHarness } from "./harness.ts";

function makeStayAnyActor() {
  const goEvent = event("GO")();
  const pingEvent = event("PING")();
  const stateA = state("a")();
  const stateC = state("c")();

  const actor = Actor({
    inputs: [goEvent, pingEvent],
    outputs: [],
    internal: [],
    states: [stateA, stateC],
    initial: stateA,
    setup: (machine) => {
      machine.state(stateA).on(goEvent, { to: [stateC], handler: () => ({ state: stateC }) });
      machine.any().on(pingEvent, { handler: () => ({}) });
    },
  });
  return { actor, pingEvent };
}

describe("onAny edge without a target (stay)", () => {
  test("a stay onAny edge is covered by its event firing from a state in scope", () => {
    const { actor, pingEvent } = makeStayAnyActor();
    const harness = createTestHarness(actor);
    harness.send(pingEvent.create());

    const { uncovered } = computeCoverage(harness.graph, {
      history: harness.history,
    }).transitions;
    expect(uncovered.map((edge) => `${edge.from}:${edge.event}`)).toEqual(["a:GO"]);
    expect(() => assertAllTransitionsVisited(harness.graph, { history: harness.history })).toThrow(
      /a:GO/,
    );
  });
});

describe("onAny stay edge at root with regions", () => {
  test("a root stay onAny edge is uncovered when RESET fired only inside regions", () => {
    const resetEvent = event("RESET")();
    const idleState = state("idle")();
    const child = Actor({
      inputs: [resetEvent],
      outputs: [],
      states: [idleState],
      initial: idleState,
      setup: (machine) => {
        machine.any().on(resetEvent, { handler: () => ({}) });
      },
    });
    const rootState = state("root")();
    const actor = Actor({
      inputs: [resetEvent],
      outputs: [],
      states: [rootState],
      initial: rootState,
      regions: { r1: child, r2: child },
      setup: (machine) => {
        machine.any().on(resetEvent, { handler: () => ({}) });
      },
    });
    const graph = buildGraph(actor);
    const history = createHistory();

    history.append({
      type: "transition",
      data: { from: "r1.idle", event: "RESET", to: "r1.idle" },
    });
    history.append({
      type: "transition",
      data: { from: "r2.idle", event: "RESET", to: "r2.idle" },
    });

    expect(computeCoverage(graph, { history }).transitions.uncovered).toContainEqual({
      from: "*",
      event: "RESET",
    });
  });
});
