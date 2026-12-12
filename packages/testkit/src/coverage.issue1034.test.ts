import { Actor, event, state } from "@mantaq/core";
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
