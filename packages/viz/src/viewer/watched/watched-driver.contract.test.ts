import { describe, expect, test } from "vite-plus/test";
import type {
  VizActorRef,
  VizActorState,
  VizChild,
  VizJson,
  VizLiveChild,
  VizLiveState,
  VizLiveStep,
  VizRemovedChild,
  VizStep,
} from "../../schema.ts";
import { WATCH_KEPT_STEPS, watchedDriver, type WatchStepMessage } from "./watched-driver.ts";

const payloadNone: VizJson = JSON.parse("null");
const noLast: VizLiveState["last"] = JSON.parse("null");
const noError: VizLiveStep["error"] = JSON.parse("null");
const paid: VizJson = JSON.parse('"paid"');

const itemA: VizChild = { map: "items", key: "a", state: "open" };
const itemAClosed: VizChild = { map: "items", key: "a", state: "closed" };
const itemB: VizChild = { map: "items", key: "b", state: "open" };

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

function actorState(state: string, context: VizJson): VizActorState {
  return { state, regions: {}, children: [], context, payload: paid };
}

interface StepMessageOptions {
  last: VizLiveState["last"];
}

function stepMessage(state: VizActorState, options: StepMessageOptions): WatchStepMessage {
  return { kind: "step", machine: "checkout", last: options.last, after: [], state };
}

/** The message that makes position `index`: state `s<index>`, context {n}, event `e<index>`. */
function numbered(index: number): WatchStepMessage {
  return stepMessage(actorState(`s${index}`, { n: index }), { last: liveStep(`e${index}`) });
}

function kept(event: string): VizStep {
  return { kind: "event", event, payload: payloadNone };
}

interface AtOptions {
  steps: VizStep[];
  last: VizLiveState["last"];
}

/** The full state at a position with no children, after, timers or waiting. */
function at(state: VizActorState, options: AtOptions): VizLiveState {
  return {
    ...state,
    children: [],
    removed: [],
    steps: options.steps,
    last: options.last,
    after: [],
    timers: [],
    effectMode: "real",
    waiting: [],
  };
}

describe("watchedDriver contract", () => {
  test("the base is the first message's state, with no steps, no last and no after", () => {
    const state = { ...actorState("idle", { n: 0 }), regions: { upload: "upload.idle" } };
    const first: WatchStepMessage = {
      ...stepMessage(state, { last: liveStep("ignoredFirst") }),
      after: [liveStep("x")],
    };
    expect(watchedDriver(first).reset()).toEqual(at(state, { steps: [], last: noLast }));
  });

  test("the base lists the children of the first message with since 0", () => {
    const state = { ...actorState("idle", { n: 0 }), children: [itemA, itemB] };
    const first = stepMessage(state, { last: liveStep("ignoredFirst") });
    expect(watchedDriver(first).reset()).toEqual({
      ...at(state, { steps: [], last: noLast }),
      children: [
        { ...itemA, since: 0 },
        { ...itemB, since: 0 },
      ],
    });
  });

  test("a kept step is an event with payload null and no actor when last has none", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    expect(driver.watched()).toStrictEqual([{ kind: "event", event: "e1", payload: payloadNone }]);
  });

  test("a kept step takes actor from last when last has one", () => {
    const actor: VizActorRef = { region: "upload" };
    const driver = watchedDriver(numbered(0));
    driver.take(stepMessage(actorState("s1", { n: 1 }), { last: { ...liveStep("e1"), actor } }));
    expect(driver.watched()).toStrictEqual([
      { kind: "event", event: "e1", payload: payloadNone, actor },
    ]);
  });

  test("a kept step is one object: the same in watched() and in the steps of the states holding it", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    driver.take(numbered(2));
    driver.reset();
    const atOne = driver.step({ kind: "advance", ms: 1 });
    const atTwo = driver.step({ kind: "advance", ms: 1 });
    expect([
      atOne.steps[0] === driver.watched()[0],
      atTwo.steps[0] === driver.watched()[0],
    ]).toEqual([true, true]);
  });

  test("watched() lists every kept step, oldest first, wherever the cursor is", () => {
    const driver = watchedDriver(numbered(0));
    expect(driver.watched()).toEqual([]);
    driver.take(numbered(1));
    driver.take(numbered(2));
    driver.reset();
    expect(driver.watched()).toEqual([kept("e1"), kept("e2")]);
  });

  test("the cursor starts at the newest position, so step() returns the newest state and the cursor stays", () => {
    const driver = watchedDriver(numbered(0));
    const base = at(actorState("s0", { n: 0 }), { steps: [], last: noLast });
    expect({
      watched: driver.watched(),
      first: driver.step({ kind: "advance", ms: 1 }),
      second: driver.step({ kind: "advance", ms: 1 }),
    }).toEqual({ watched: [], first: base, second: base });
  });

  test("reset() moves the cursor to 0 and returns the state there", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    expect(driver.reset()).toEqual(at(actorState("s0", { n: 0 }), { steps: [], last: noLast }));
  });

  test("step() moves the cursor one position on and returns that state; it does not read the step", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    driver.take(numbered(2));
    driver.reset();
    const withAdvance = driver.step({ kind: "advance", ms: 5 });
    expect(withAdvance).toEqual({
      ...at(actorState("s1", { n: 1 }), { steps: [kept("e1")], last: liveStep("e1") }),
    });
    driver.reset();
    expect(driver.step({ kind: "event", event: "other", payload: paid })).toEqual(withAdvance);
  });

  test("toNewest() moves the cursor to the newest position", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    driver.take(numbered(2));
    driver.reset();
    driver.toNewest();
    expect(driver.step({ kind: "advance", ms: 1 })).toEqual(
      at(actorState("s2", { n: 2 }), { steps: [kept("e1"), kept("e2")], last: liveStep("e2") }),
    );
  });

  test("a take with last, the cursor at the newest, moves to the new position and calls the listener with it", () => {
    const driver = watchedDriver(numbered(0));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.take(numbered(1));
    expect(seen).toEqual([
      at(actorState("s1", { n: 1 }), { steps: [kept("e1")], last: liveStep("e1") }),
    ]);
  });

  test("a take with the cursor behind the newest keeps the cursor and calls no listener", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    driver.take(numbered(2));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.reset();
    driver.take(numbered(3));
    expect({ calls: seen, stepped: driver.step({ kind: "advance", ms: 1 }) }).toEqual({
      calls: [],
      stepped: at(actorState("s1", { n: 1 }), { steps: [kept("e1")], last: liveStep("e1") }),
    });
  });

  test("listen() replaces the listener set before it", () => {
    const driver = watchedDriver(numbered(0));
    const replaced: VizLiveState[] = [];
    const current: VizLiveState[] = [];
    driver.listen((state) => {
      replaced.push(state);
    });
    driver.listen((state) => {
      current.push(state);
    });
    driver.take(numbered(1));
    expect({ replaced, current }).toEqual({
      replaced: [],
      current: [at(actorState("s1", { n: 1 }), { steps: [kept("e1")], last: liveStep("e1") })],
    });
  });

  test("reset(), step() and toNewest() never call the listener", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(numbered(1));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.reset();
    driver.step({ kind: "advance", ms: 1 });
    driver.toNewest();
    expect(seen).toEqual([]);
  });

  test("a step() at the newest returns the newest state and leaves the cursor there", () => {
    const driver = watchedDriver(numbered(0));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.take(numbered(1));
    const newestState = at(actorState("s1", { n: 1 }), {
      steps: [kept("e1")],
      last: liveStep("e1"),
    });
    expect(driver.step({ kind: "advance", ms: 1 })).toEqual(newestState);
    driver.take(numbered(2));
    expect(seen.slice(1)).toEqual([
      at(actorState("s2", { n: 2 }), {
        steps: [kept("e1"), kept("e2")],
        last: liveStep("e2"),
      }),
    ]);
  });

  test("a take with last null on the base sets the base state and keeps its last null", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(stepMessage(actorState("s0b", { n: 9 }), { last: noLast }));
    expect(driver.reset()).toEqual(at(actorState("s0b", { n: 9 }), { steps: [], last: noLast }));
  });

  test("a take with last null on the newest position takes its state, keeps its last, appends after, and sets children at its own step count", () => {
    const driver = watchedDriver(numbered(0));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.take({
      ...stepMessage(actorState("s1", { n: 1 }), { last: liveStep("e1") }),
      after: [liveStep("a1")],
    });
    driver.take({
      ...stepMessage({ ...actorState("s1b", { n: 2 }), children: [itemA] }, { last: noLast }),
      after: [liveStep("a2")],
    });
    expect(seen.slice(1)).toEqual([
      {
        ...at(actorState("s1b", { n: 2 }), { steps: [kept("e1")], last: liveStep("e1") }),
        after: [liveStep("a1"), liveStep("a2")],
        children: [{ ...itemA, since: 1 }],
      },
    ]);
  });

  test("a take with last null uses the newest position's own children as before", () => {
    const driver = watchedDriver(numbered(0));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.take(
      stepMessage({ ...actorState("s1", { n: 1 }), children: [itemA] }, { last: liveStep("e1") }),
    );
    driver.take(
      stepMessage({ ...actorState("s2", { n: 2 }), children: [] }, { last: liveStep("e2") }),
    );
    driver.take(
      stepMessage({ ...actorState("s2b", { n: 3 }), children: [itemA] }, { last: noLast }),
    );
    const removedA: VizRemovedChild = { ...itemA, since: 1, until: 2 };
    expect(seen[2]).toEqual({
      ...at(actorState("s2b", { n: 3 }), { steps: [kept("e1"), kept("e2")], last: liveStep("e2") }),
      children: [{ ...itemA, since: 2 }],
      removed: [removedA],
    });
  });

  test("children: a child keeps its since while it stays; a child gone is in removed until the step that removed it", () => {
    const driver = watchedDriver(numbered(0));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.take(
      stepMessage({ ...actorState("s1", { n: 1 }), children: [itemA] }, { last: liveStep("e1") }),
    );
    driver.take(
      stepMessage(
        { ...actorState("s2", { n: 2 }), children: [itemA, itemB] },
        { last: liveStep("e2") },
      ),
    );
    driver.take(
      stepMessage({ ...actorState("s3", { n: 3 }), children: [itemB] }, { last: liveStep("e3") }),
    );
    const removedA: VizRemovedChild = { ...itemA, since: 1, until: 3 };
    const liveB: VizLiveChild = { ...itemB, since: 2 };
    expect(seen[2]).toEqual({
      ...at(actorState("s3", { n: 3 }), {
        steps: [kept("e1"), kept("e2"), kept("e3")],
        last: liveStep("e3"),
      }),
      children: [liveB],
      removed: [removedA],
    });
  });

  test("a child listed twice keeps only its first entry", () => {
    const driver = watchedDriver(numbered(0));
    const seen: VizLiveState[] = [];
    driver.listen((state) => {
      seen.push(state);
    });
    driver.take(
      stepMessage(
        { ...actorState("s1", { n: 1 }), children: [itemA, itemAClosed] },
        { last: liveStep("e1") },
      ),
    );
    expect(seen).toEqual([
      {
        ...at(actorState("s1", { n: 1 }), { steps: [kept("e1")], last: liveStep("e1") }),
        children: [{ ...itemA, since: 1 }],
      },
    ]);
  });

  test("more than WATCH_KEPT_STEPS kept: the oldest is dropped and position 1 becomes the base with last null and after []", () => {
    const driver = watchedDriver(numbered(0));
    for (let index = 1; index <= WATCH_KEPT_STEPS + 1; index += 1) {
      driver.take(numbered(index));
    }
    const expectedKept: VizStep[] = [];
    for (let index = 2; index <= WATCH_KEPT_STEPS + 1; index += 1) {
      expectedKept.push(kept(`e${index}`));
    }
    expect({ kept: driver.watched(), base: driver.reset() }).toEqual({
      kept: expectedKept,
      base: at(actorState("s1", { n: 1 }), { steps: [], last: noLast }),
    });
  });

  test("after a drop, a reader behind the newest moves back by one, onto the same state", () => {
    const driver = watchedDriver(numbered(0));
    for (let index = 1; index <= WATCH_KEPT_STEPS; index += 1) {
      driver.take(numbered(index));
    }
    driver.reset();
    driver.step({ kind: "advance", ms: 1 });
    driver.step({ kind: "advance", ms: 1 });
    driver.step({ kind: "advance", ms: 1 });
    driver.take(numbered(WATCH_KEPT_STEPS + 1));
    expect(driver.step({ kind: "advance", ms: 1 })).toEqual(
      at(actorState("s4", { n: 4 }), {
        steps: [kept("e2"), kept("e3"), kept("e4")],
        last: liveStep("e4"),
      }),
    );
  });

  test("after a drop, a reader at position 0 stays at 0", () => {
    const driver = watchedDriver(numbered(0));
    for (let index = 1; index <= WATCH_KEPT_STEPS; index += 1) {
      driver.take(numbered(index));
    }
    driver.reset();
    driver.take(numbered(WATCH_KEPT_STEPS + 1));
    expect(driver.step({ kind: "advance", ms: 1 })).toEqual(
      at(actorState("s2", { n: 2 }), { steps: [kept("e2")], last: liveStep("e2") }),
    );
  });

  test("after a take that drops the oldest, a cursor at the newest stays at the newest", () => {
    const driver = watchedDriver(numbered(0));
    const seen: VizLiveState[] = [];
    for (let index = 1; index <= WATCH_KEPT_STEPS; index += 1) {
      driver.take(numbered(index));
    }
    driver.listen((state) => {
      seen.push(state);
    });
    const newest = WATCH_KEPT_STEPS + 1;
    driver.take(numbered(newest));
    const keptAfter: VizStep[] = [];
    for (let index = 2; index <= newest; index += 1) {
      keptAfter.push(kept(`e${index}`));
    }
    expect(seen).toEqual([
      at(actorState(`s${newest}`, { n: newest }), {
        steps: keptAfter,
        last: liveStep(`e${newest}`),
      }),
    ]);
    expect(driver.step({ kind: "advance", ms: 1 })).toEqual(
      at(actorState(`s${newest}`, { n: newest }), {
        steps: keptAfter,
        last: liveStep(`e${newest}`),
      }),
    );
  });

  test("what watched() and a returned state hand out is not changed by later calls", () => {
    const driver = watchedDriver(numbered(0));
    driver.take(
      stepMessage({ ...actorState("s1", { n: 1 }), children: [itemA] }, { last: liveStep("e1") }),
    );
    const base = driver.reset();
    const listed = driver.watched();
    driver.take(numbered(2));
    for (let index = 3; index <= WATCH_KEPT_STEPS + 2; index += 1) {
      driver.take(numbered(index));
    }
    driver.reset();
    driver.toNewest();
    expect({ base, listed }).toEqual({
      base: at(actorState("s0", { n: 0 }), { steps: [], last: noLast }),
      listed: [kept("e1")],
    });
  });

  test("message.machine is not read", () => {
    const driver = watchedDriver(numbered(0));
    driver.take({ ...numbered(1), machine: "elsewhere" });
    driver.reset();
    expect(driver.step({ kind: "advance", ms: 1 })).toEqual(
      at(actorState("s1", { n: 1 }), { steps: [kept("e1")], last: liveStep("e1") }),
    );
  });

  test("the driver has no dryRun and no dryWalk", () => {
    const driver = watchedDriver(numbered(0));
    expect({
      dryRun: Reflect.has(driver, "dryRun"),
      dryWalk: Reflect.has(driver, "dryWalk"),
    }).toEqual({ dryRun: false, dryWalk: false });
  });
});
