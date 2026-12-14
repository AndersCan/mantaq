import type { VizDriver, VizLiveState, VizStep } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { initialView } from "./view-state.ts";
import { openInitial, rewindView, watchDriver } from "./walk.ts";

function stepOf(event: string): VizStep {
  return { kind: "event", event, payload: null };
}

function liveOf(steps: VizStep[]): VizLiveState {
  return {
    state: "idle",
    regions: {},
    children: [],
    context: null,
    payload: null,
    steps,
    last: null,
    after: [],
    timers: [],
    effectMode: "real",
    waiting: [],
  };
}

/** A watched driver whose kept steps are `watched`; `changes` holds the listener the viewer set. */
function watching(watched: VizStep[]) {
  const changes: Array<(state: VizLiveState) => void> = [];
  // Like a real driver: reset starts empty, and each step adds to the steps the state holds.
  let held: VizStep[] = [];
  const driver: VizDriver = {
    reset: () => {
      held = [];
      return liveOf(held);
    },
    step: (step) => {
      held = [...held, step];
      return liveOf(held);
    },
    listen: (onChange) => {
      changes.push(onChange);
    },
    watched: () => watched,
  };
  return { driver, changes };
}

describe("watchDriver replay", () => {
  test("a state that cannot line up replays only the steps the reader kept, and reports the steps dropped meanwhile", () => {
    const [a, b, c, fourth] = ["a", "b", "c", "d"].map(stepOf);
    const view = initialView({}, { events: [] });
    view.watched = true;
    view.live = liveOf([a, b]);
    const { driver, changes } = watching([a, b, c, fourth]);
    const redraws: number[] = [];
    watchDriver(view, { driver, redraw: (dropped) => redraws.push(dropped) });
    changes[0]?.(liveOf([a, b, c, fourth]));
    expect({ steps: view.live?.steps, redraws }).toEqual({ steps: [a, b], redraws: [0] });
  });

  test("when the oldest step the reader saw is dropped, the reader keeps the steps after it and redraws with the count dropped", () => {
    const [a, b, c, fourth] = ["a", "b", "c", "d"].map(stepOf);
    const view = initialView({}, { events: [] });
    view.watched = true;
    view.live = liveOf([a, b]);
    const { driver, changes } = watching([b, c, fourth]);
    const redraws: number[] = [];
    watchDriver(view, { driver, redraw: (dropped) => redraws.push(dropped) });
    changes[0]?.(liveOf([b, c, fourth]));
    expect({ steps: view.live?.steps, redraws }).toEqual({ steps: [b], redraws: [1] });
  });
});

interface DriverOfOptions {
  /** The steps a watched driver keeps; without it the driver is not a watched one. */
  watched?: VizStep[];
}

/** A driver that keeps every step except `ignored`. */
function driverOf(ignored: string | undefined, options: DriverOfOptions = {}): VizDriver {
  let held: VizStep[] = [];
  const driver: VizDriver = {
    reset: () => {
      held = [];
      return liveOf(held);
    },
    step: (step) => {
      const skipped = step.kind === "event" && step.event === ignored;
      if (!skipped) held = [...held, step];
      return liveOf(held);
    },
  };
  const { watched } = options;
  if (watched !== undefined) driver.watched = () => watched;
  return driver;
}

describe("rewindView and openInitial", () => {
  test("rewinding with no driver leaves the live state as it is", () => {
    const [a, b] = ["a", "b"].map(stepOf);
    const view = initialView({}, { events: [] });
    view.live = liveOf([a, b]);
    const before = view.live;
    rewindView(view, { driver: undefined, length: 1 });
    expect(view.live).toBe(before);
  });

  test("rewinding with no live state does nothing", () => {
    const view = initialView({}, { events: [] });
    const before = view.live;
    rewindView(view, { driver: driverOf(undefined), length: 1 });
    expect(view.live).toBe(before);
  });

  test("an unwatched driver rewinds by replaying the view's own steps, and skips no step", () => {
    const [skip, a] = [stepOf("skip"), stepOf("a")];
    const view = initialView({}, { events: [] });
    view.live = liveOf([skip, a]);
    rewindView(view, { driver: driverOf("skip"), length: 2 });
    expect(view.live?.steps).toEqual([a]);
  });

  test("a watched driver rewinds to the steps it keeps, counted from the view's step", () => {
    const [a, b, c, fourth] = ["a", "b", "c", "d"].map(stepOf);
    const view = initialView({}, { events: [] });
    view.live = liveOf([a, b, c]);
    rewindView(view, { driver: driverOf(undefined, { watched: [b, c, fourth] }), length: 2 });
    expect(view.live?.steps).toEqual([b]);
  });

  test("a watched driver opens on the steps it watched", () => {
    const [a, b] = ["a", "b"].map(stepOf);
    const view = initialView({}, { events: [] });
    openInitial(view, {
      machine: undefined,
      driver: driverOf(undefined, { watched: [a, b] }),
      options: {},
    });
    expect(view.live?.steps).toEqual([a, b]);
  });

  test("replay of a watched driver stops at the first step that does not grow the walk", () => {
    const [skip, a] = [stepOf("skip"), stepOf("a")];
    const view = initialView({}, { events: [] });
    openInitial(view, {
      machine: undefined,
      driver: driverOf("skip", { watched: [skip, a] }),
      options: {},
    });
    expect(view.live?.steps).toEqual([]);
  });

  test("replay of an unwatched driver goes on past a step that does not grow the walk", () => {
    const [skip, a] = [stepOf("skip"), stepOf("a")];
    const view = initialView({}, { events: [] });
    view.live = liveOf([skip, a]);
    rewindView(view, { driver: driverOf("skip"), length: 2 });
    expect(view.live?.steps).toEqual([a]);
  });
});
