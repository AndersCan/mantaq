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
const eStep = step("e");

const lastOne = liveStep("l1");
const lastTwo = liveStep("l2");
const lastThree = liveStep("l3");
const lastFour = liveStep("l4");

const afterOne: VizLiveStep[] = [liveStep("x1")];
const afterTwo: VizLiveStep[] = [liveStep("x2")];
const afterThree: VizLiveStep[] = [liveStep("x3")];
const afterY: VizLiveStep[] = [liveStep("y")];

describe("takeState", () => {
  test("replays when the view has no live state", () => {
    const view = viewOf(null, { afters: [], lasts: [] });
    expect(takeState(view, { reportedState: liveOf([aStep]) })).toEqual({ kind: "replay" });
    expect(view).toEqual(viewOf(null, { afters: [], lasts: [] }));
  });

  test("replays, leaving the view as it was, when no step the view shows is the state's first step", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    expect(takeState(view, { reportedState: liveOf([cStep, dStep]) })).toEqual({ kind: "replay" });
    expect(view).toEqual(
      viewOf(liveOf([aStep, bStep]), { afters: [afterOne, afterTwo], lasts: [lastOne, lastTwo] }),
    );
  });

  test("compares steps as objects (===), not by their fields", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    expect(takeState(view, { reportedState: liveOf([step("a"), cStep]) })).toEqual({
      kind: "replay",
    });
    expect(view).toEqual(
      viewOf(liveOf([aStep, bStep]), { afters: [afterOne, afterTwo], lasts: [lastOne, lastTwo] }),
    );
  });

  test("replays when the state has no steps and the view has some", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    expect(takeState(view, { reportedState: liveOf([]) })).toEqual({ kind: "replay" });
    expect(view).toEqual(
      viewOf(liveOf([aStep, bStep]), { afters: [afterOne, afterTwo], lasts: [lastOne, lastTwo] }),
    );
  });

  test("replays when the state is more than one step past the view", () => {
    const view = viewOf(liveOf([aStep]), { afters: [afterOne], lasts: [lastOne] });
    expect(takeState(view, { reportedState: liveOf([aStep, bStep, cStep]) })).toEqual({
      kind: "replay",
    });
    expect(view).toEqual(viewOf(liveOf([aStep]), { afters: [afterOne], lasts: [lastOne] }));
  });

  test("replays when the view has no steps and the state has more than one", () => {
    const view = viewOf(liveOf([]), { afters: [], lasts: [] });
    expect(takeState(view, { reportedState: liveOf([aStep, bStep]) })).toEqual({ kind: "replay" });
    expect(view).toEqual(viewOf(liveOf([]), { afters: [], lasts: [] }));
  });

  test("replays when the state is two steps past the view after dropping the oldest steps", () => {
    const view = viewOf(liveOf([aStep, bStep, cStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    expect(takeState(view, { reportedState: liveOf([bStep, cStep, dStep, eStep]) })).toEqual({
      kind: "replay",
    });
    expect(view).toEqual(
      viewOf(liveOf([aStep, bStep, cStep]), {
        afters: [afterOne, afterTwo, afterThree],
        lasts: [lastOne, lastTwo, lastThree],
      }),
    );
  });

  test("takes a state of the same length, replacing the newest after and last", () => {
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

  test("keeps the newest last entry when the state has no last step", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    const state = liveOf([aStep, cStep], { after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(viewOf(state, { afters: [afterOne, afterY], lasts: [lastOne, lastTwo] }));
  });

  test("leaves the afters empty when the view has no afters", () => {
    const view = viewOf(liveOf([aStep, bStep]), { afters: [], lasts: [lastOne, lastTwo] });
    const state = liveOf([aStep, cStep], { last: lastThree });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(viewOf(state, { afters: [], lasts: [lastOne, lastThree] }));
  });

  test("takes a state one step longer, pushing its after and last", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    const state = liveOf([aStep, bStep, cStep], { last: lastThree, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(
      viewOf(state, { afters: [afterOne, afterTwo, afterY], lasts: [lastOne, lastTwo, lastThree] }),
    );
  });

  test("pushes a null last when the state one step longer has no last step", () => {
    const view = viewOf(liveOf([aStep, bStep]), {
      afters: [afterOne, afterTwo],
      lasts: [lastOne, lastTwo],
    });
    const state = liveOf([aStep, bStep, cStep], { after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(
      viewOf(state, { afters: [afterOne, afterTwo, afterY], lasts: [lastOne, lastTwo, NO_LAST] }),
    );
  });

  test("takes a state one step long into a view with no steps", () => {
    const view = viewOf(liveOf([]), { afters: [], lasts: [] });
    const state = liveOf([cStep], { last: lastThree, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(viewOf(state, { afters: [afterY], lasts: [lastThree] }));
  });

  test("takes a state with no steps into a view with no steps", () => {
    const view = viewOf(liveOf([]), { afters: [], lasts: [] });
    const state = liveOf([]);
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual(viewOf(state, { afters: [], lasts: [] }));
  });

  test("drops the oldest steps the state no longer has, then pushes its after and last", () => {
    const view = viewOf(liveOf([aStep, bStep, cStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    const state = liveOf([bStep, cStep, dStep], { last: lastFour, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 1 });
    expect(view).toEqual(
      viewOf(state, {
        afters: [afterTwo, afterThree, afterY],
        lasts: [lastTwo, lastThree, lastFour],
      }),
    );
  });

  test("drops the oldest steps the state no longer has, then replaces the newest after and last", () => {
    const view = viewOf(liveOf([aStep, bStep, cStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    const state = liveOf([bStep, cStep], { last: lastFour, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 1 });
    expect(view).toEqual(viewOf(state, { afters: [afterTwo, afterY], lasts: [lastTwo, lastFour] }));
  });

  test("counts drops to the first entry of the view's steps that is the state's first step", () => {
    const view = viewOf(liveOf([aStep, bStep, bStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    const state = liveOf([bStep, dStep], { last: lastFour, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 1 });
    expect(view).toEqual(viewOf(state, { afters: [afterTwo, afterY], lasts: [lastTwo, lastFour] }));
  });

  test("leaves selection, followed child, tab, focus path and viewport as they were", () => {
    const view: ViewState = {
      ...viewOf(liveOf([aStep, bStep]), {
        afters: [afterOne, afterTwo],
        lasts: [lastOne, lastTwo],
      }),
      tab: "details",
      picked: { map: "photos", key: "p1" },
      viewport: { scale: 2, tool: "select", sizing: "fitted" },
    };
    const state = liveOf([aStep, cStep], { last: lastThree, after: afterY });
    expect(takeState(view, { reportedState: state })).toEqual({ kind: "taken", dropped: 0 });
    expect(view).toEqual({
      ...viewOf(state, { afters: [afterOne, afterY], lasts: [lastOne, lastThree] }),
      tab: "details",
      picked: { map: "photos", key: "p1" },
      viewport: { scale: 2, tool: "select", sizing: "fitted" },
    });
  });
});

describe("droppedSince", () => {
  test("is 0 when the view has no live state", () => {
    expect(droppedSince(viewOf(null, { afters: [], lasts: [] }), { watched: [aStep] })).toBe(0);
  });

  test("is 0 when the view's live state has no steps", () => {
    const view = viewOf(liveOf([]), { afters: [], lasts: [] });
    expect(droppedSince(view, { watched: [aStep] })).toBe(0);
    expect(droppedSince(view, { watched: [] })).toBe(0);
  });

  test("is the view's step count when nothing is watched", () => {
    const view = viewOf(liveOf([aStep, bStep, cStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    expect(droppedSince(view, { watched: [] })).toBe(3);
  });

  test("is the index of the first watched step among the view's steps", () => {
    const view = viewOf(liveOf([aStep, bStep, cStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    expect(droppedSince(view, { watched: [bStep, cStep, dStep] })).toBe(1);
  });

  test("is the view's step count when the first watched step is not among the view's steps", () => {
    const view = viewOf(liveOf([aStep, bStep, cStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    expect(droppedSince(view, { watched: [dStep, eStep] })).toBe(3);
  });

  test("compares steps as objects, so an equal copy of a view step does not match", () => {
    const view = viewOf(liveOf([aStep, bStep, cStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    expect(droppedSince(view, { watched: [step("a")] })).toBe(3);
  });

  test("counts to the first view step that is the first watched step", () => {
    const view = viewOf(liveOf([bStep, cStep, bStep]), {
      afters: [afterOne, afterTwo, afterThree],
      lasts: [lastOne, lastTwo, lastThree],
    });
    expect(droppedSince(view, { watched: [bStep] })).toBe(0);
  });
});
