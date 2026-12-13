import { Actor, event, state } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import { parseInitialName } from "./parse-graph.ts";

function createActorWithInitial() {
  const idleState = state("idle")();
  const goEvent = event("GO")();

  return Actor({
    inputs: [goEvent],
    outputs: [],
    internal: [],
    states: [idleState],
    initial: idleState,
    setup: () => {},
  });
}

describe("parseInitialName", () => {
  test("returns the name of an initial state built by @mantaq/core", () => {
    const actor = createActorWithInitial();

    expect(parseInitialName(actor.options)).toBe("idle");
  });

  test("returns the name when the initial state is wrapped in { state }", () => {
    const idleState = state("idle")();

    expect(parseInitialName({ initial: { state: idleState } })).toBe("idle");
  });

  test("returns undefined when no initial state is present", () => {
    expect(parseInitialName({})).toBeUndefined();
    expect(parseInitialName(undefined)).toBeUndefined();
  });

  test("returns undefined for a plain { name } object that is not a state", () => {
    expect(parseInitialName({ initial: { name: "idle" } })).toBeUndefined();
  });
});
