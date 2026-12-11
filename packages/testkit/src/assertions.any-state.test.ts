import { assertAllStatesVisited, assertAllTransitionsVisited } from "./assertions.ts";
import { Actor, event, state } from "@mantaq/core";
import { buildGraph, createHistory } from "@mantaq/traversal";
import type { History, HistoryEntry } from "@mantaq/traversal";
import { describe, expect, test } from "vite-plus/test";

function makeActorWithAny() {
  const goEvent = event("GO")();
  const resetEvent = event("RESET")();
  const stateA = state("a")();
  const stateB = state("b")();

  return Actor({
    inputs: [goEvent, resetEvent],
    outputs: [],
    internal: [],
    states: [stateA, stateB],
    initial: stateA,
    setup: (machine) => {
      machine.state(stateA).on(goEvent, { to: [stateB], handler: () => ({ state: stateB }) });
      machine.any().on(resetEvent, { to: [stateA], handler: () => ({ state: stateA }) });
    },
  });
}

function historyWith(...entries: HistoryEntry[]): History {
  const history = createHistory();
  for (const entry of entries) {
    history.append(entry);
  }
  return history;
}

describe("assertAllStatesVisited with an any-state node", () => {
  test("ignores the '*' any-node when every real state was visited", () => {
    const graph = buildGraph(makeActorWithAny());
    const history = historyWith(
      { type: "state_visit", data: { stateName: "a" } },
      { type: "state_visit", data: { stateName: "b" } },
    );
    expect(() => assertAllStatesVisited(graph, { history })).not.toThrow();
  });
});

describe("assertAllTransitionsVisited with an any-state node", () => {
  test("counts an onAny edge as covered once its event fired from a state in scope", () => {
    const graph = buildGraph(makeActorWithAny());
    const history = historyWith(
      { type: "transition", data: { from: "a", event: "GO", to: "b" } },
      { type: "transition", data: { from: "b", event: "RESET", to: "a" } },
    );
    expect(() => assertAllTransitionsVisited(graph, { history })).not.toThrow();
  });

  test("fails when the onAny event never fired", () => {
    const graph = buildGraph(makeActorWithAny());
    const history = historyWith({ type: "transition", data: { from: "a", event: "GO", to: "b" } });
    expect(() => assertAllTransitionsVisited(graph, { history })).toThrow(/\*:RESET/);
  });
});
