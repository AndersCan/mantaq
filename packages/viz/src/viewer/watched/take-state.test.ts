import { describe, expect, test } from "vite-plus/test";
import type { VizJson, VizLiveState, VizLiveStep, VizStep } from "../../schema.ts";
import { initialView, type ViewState } from "../mount/view-state.ts";
import { droppedSince, takeState } from "./take-state.ts";

const NONE: VizJson = JSON.parse("null");
const NO_LAST: VizLiveState["last"] = JSON.parse("null");
const NO_ERROR: VizLiveStep["error"] = JSON.parse("null");
const EMPTY: VizJson = JSON.parse("{}");

function step(event: string): VizStep {
  return { kind: "event", event, payload: NONE };
}

function liveStep(event: string): VizLiveStep {
  return {
    from: "inCart",
    event,
    to: "paying",
    outcome: "transition",
    effects: [],
    sent: [],
    context: EMPTY,
    error: NO_ERROR,
  };
}

interface LiveOfOptions {
  last?: VizLiveState["last"];
  after?: VizLiveStep[];
}

function liveOf(steps: VizStep[], options: LiveOfOptions = {}): VizLiveState {
  return {
    state: "inCart",
    regions: {},
    children: [],
    context: EMPTY,
    payload: NONE,
    steps,
    last: options.last === undefined ? NO_LAST : options.last,
    after: options.after ?? [],
    timers: [],
    effectMode: "real",
    waiting: [],
  };
}

interface ViewOfOptions {
  afters: ViewState["afters"];
  lasts: ViewState["lasts"];
}

function viewOf(live: ViewState["live"], options: ViewOfOptions): ViewState {
  return { ...initialView({}, { events: [] }), live, afters: options.afters, lasts: options.lasts };
}

const aStep = step("a");
const bStep = step("b");
const cStep = step("c");
const dStep = step("d");

const lastOne = liveStep("l1");
const lastTwo = liveStep("l2");
const lastThree = liveStep("l3");
const afterOne: VizLiveStep[] = [liveStep("x1")];
const afterTwo: VizLiveStep[] = [liveStep("x2")];
const afterY: VizLiveStep[] = [liveStep("y")];

describe("takeState edges", () => {
  test("takes a same-length state without dropping when its first step is the view's first step", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    const state = liveOf([aStep, cStep], { last: lastThree, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(
      viewOf(state, { afters: [afterOne, afterY], lasts: [lastOne, lastThree] }),
    );
  });

  test("stores the state's after and last entries as the view's newest entries", () => {
    const view = viewOf(liveOf([aStep]), { afters: [afterOne], lasts: [lastOne] });
    const reportedState = liveOf([aStep, bStep], { last: lastThree, after: afterY });
    expect(takeState(view, { reportedState })).toEqual({ kind: "taken", dropped: 0 });
    expect(view.afters[1]).toBe(afterY);
  });

  test("pushes a null last and keeps the view's entries when a grown state has no last step", () => {
    const view = viewOf(liveOf([aStep]), { afters: [afterOne], lasts: [lastOne] });
    const state = liveOf([aStep, bStep], { after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(viewOf(state, { afters: [afterOne, afterY], lasts: [lastOne, NO_LAST] }));
  });

  test("a same-length state with no steps and a last step leaves the view with no lasts", () => {
    const view = viewOf(liveOf([]), { afters: [], lasts: [] });
    const reportedState = liveOf([], { last: lastThree });
    expect(takeState(view, { reportedState })).toEqual({ kind: "taken", dropped: 0 });
    expect(view.lasts).toStrictEqual([]);
  });

  test("drops the first step, then replaces the newest entry when the state is the same length", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    const state = liveOf([bStep], { last: lastThree, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 1 });
    expect(view).toEqual(viewOf(state, { afters: [afterY], lasts: [lastThree] }));
  });

  test("leaves lasts empty when a same-length state has a last step but the view has no lasts", () => {
    const view = viewOf(liveOf([aStep]), { afters: [afterOne], lasts: [] });
    const reportedState = liveOf([aStep], { last: lastThree, after: afterY });
    expect(takeState(view, { reportedState })).toEqual({ kind: "taken", dropped: 0 });
    expect(Object.keys(view.lasts)).toEqual([]);
  });

  test("replays when the state's first step is not among the view's steps, even if the view has steps", () => {
    const view = viewOf(liveOf([aStep]), { afters: [afterOne], lasts: [lastOne] });
    expect(takeState(view, { reportedState: liveOf([dStep]) })).toEqual({ kind: "replay" });
    expect(view).toEqual(viewOf(liveOf([aStep]), { afters: [afterOne], lasts: [lastOne] }));
  });

  test("takes a state one step long into a view with no steps and no afters", () => {
    const view = viewOf(liveOf([]), { afters: [], lasts: [] });
    const state = liveOf([aStep]);
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(viewOf(state, { afters: [[]], lasts: [NO_LAST] }));
  });
});

describe("droppedSince edges", () => {
  test("is 0 when the view has no live state and watched is empty", () => {
    expect(droppedSince(viewOf(null, { afters: [], lasts: [] }), { watched: [] })).toBe(0);
  });

  test("is the view's step count when watched has steps none of which the view shows", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    expect(droppedSince(view, { watched: [cStep] })).toBe(2);
  });

  test("is 0 when the watched first step is the view's first step", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    expect(droppedSince(view, { watched: [aStep, bStep] })).toBe(0);
  });
});
