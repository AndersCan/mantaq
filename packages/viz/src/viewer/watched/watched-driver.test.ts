import { describe, expect, test } from "vite-plus/test";
import type { VizActorState, VizJson, VizLiveStep, VizStep } from "../../schema.ts";
import { watchedDriver, type WatchStepMessage } from "./watched-driver.ts";

const payloadNone: VizJson = JSON.parse("null");
const noError: VizLiveStep["error"] = JSON.parse("null");
const noLast: WatchStepMessage["last"] = JSON.parse("null");
const advance: VizStep = { kind: "advance", ms: 1 };

function liveStep(event: string): VizLiveStep {
  return {
    from: "idle",
    event,
    to: "busy",
    outcome: "transition",
    effects: [],
    sent: [],
    context: {},
    error: noError,
  };
}

function actorState(state: string): VizActorState {
  return { state, regions: {}, children: [], context: {}, payload: payloadNone };
}

function numbered(index: number): WatchStepMessage {
  return {
    kind: "step",
    machine: "checkout",
    last: liveStep(`e${index}`),
    after: [],
    state: actorState(`s${index}`),
  };
}

describe("watchedDriver", () => {
  test("the base of a driver with no steps is the first state, at position 0", () => {
    const driver = watchedDriver(numbered(0));
    expect(driver.reset().state).toBe("s0");
    expect(driver.watched()).toEqual([]);
  });

  test("a kept step with an actor carries it, and one without has no actor key", () => {
    const driver = watchedDriver(numbered(0));
    driver.take({
      ...numbered(1),
      last: { ...liveStep("e1"), actor: { map: "items", key: "a" } },
    });
    driver.take(numbered(2));
    expect(driver.watched()).toStrictEqual([
      { kind: "event", event: "e1", payload: payloadNone, actor: { map: "items", key: "a" } },
      { kind: "event", event: "e2", payload: payloadNone },
    ]);
  });

  test("watched() returns a copy: changing it does not change the driver", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    const listed: VizStep[] = [...driver.watched()];
    listed.pop();
    expect(driver.watched()).toHaveLength(1);
  });

  test("step() at the newest stays at the newest and returns its state", () => {
    const driver = watchedDriver(numbered(0));
    expect([driver.step(advance).state, driver.step(advance).state]).toEqual(["s0", "s0"]);
  });

  test("toNewest() after reset() puts the cursor back at the newest position", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    driver.reset();
    driver.toNewest();
    expect(driver.step(advance).state).toBe("s1");
  });

  test("step() walks one position per call, and stays at the newest", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    driver.take(numbered(2));
    driver.reset();
    expect([
      driver.step(advance).state,
      driver.step(advance).state,
      driver.step(advance).state,
    ]).toEqual(["s1", "s2", "s2"]);
  });

  test("a take with last null on the newest position updates its state and keeps its last", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    driver.take({ ...numbered(2), last: noLast, state: actorState("s1b") });
    expect(driver.reset().state).toBe("s0");
    expect(driver.step(advance)).toMatchObject({ state: "s1b", last: liveStep("e1") });
  });

  test("a take with last null sets the base state when the cursor is on the base", () => {
    const driver = watchedDriver(numbered(0));
    driver.take({ ...numbered(1), last: null, state: actorState("base2") });
    expect(driver.reset()).toMatchObject({ state: "base2", last: noLast, after: [] });
  });
});
