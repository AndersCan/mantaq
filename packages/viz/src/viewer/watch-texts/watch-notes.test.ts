import { describe, expect, test } from "vite-plus/test";
import type { VizJson, VizLiveChild, VizLiveState, VizRemovedChild } from "../../schema.ts";
import type { ViewState } from "../mount/view-state.ts";
import { nextGoneChild } from "./watch-notes.ts";

const NO_PICK: ViewState["picked"] = JSON.parse("null");
const gone = { map: "photos", key: "p1", text: "p1 was here" };
const followed = { map: "photos", key: "p1" };

const NO_LAST: VizLiveState["last"] = JSON.parse("null");
const NOTHING: VizJson = JSON.parse("null");
const EMPTY: VizJson = JSON.parse("{}");

interface LiveWithOptions {
  removed?: VizRemovedChild[];
}

function liveWith(children: VizLiveChild[], options: LiveWithOptions = {}): VizLiveState {
  const base: VizLiveState = {
    state: "idle",
    regions: {},
    children,
    context: EMPTY,
    payload: NOTHING,
    steps: [],
    last: NO_LAST,
    after: [],
    timers: [],
    effectMode: "real",
    waiting: [],
  };
  return options.removed === undefined ? base : { ...base, removed: options.removed };
}

const childP1: VizLiveChild = { map: "photos", key: "p1", state: "photos.idle", since: 0 };

describe("nextGoneChild: the line names the state's local name", () => {
  test("uses the whole id when a state has no region dot", () => {
    const removed: VizRemovedChild = {
      map: "photos",
      key: "p1",
      state: "done",
      since: 0,
      until: 1,
    };
    expect(
      nextGoneChild({
        live: liveWith([], { removed: [removed] }),
        picked: followed,
        gone: undefined,
      }),
    ).toEqual({
      map: "photos",
      key: "p1",
      text: "p1, which you followed, is gone; it was last in done.",
    });
  });

  test("takes the segment after the last dot of a nested state id", () => {
    const removed: VizRemovedChild = {
      map: "photos",
      key: "p1",
      state: "photos.upload.sending",
      since: 0,
      until: 1,
    };
    expect(
      nextGoneChild({
        live: liveWith([], { removed: [removed] }),
        picked: followed,
        gone: undefined,
      })?.text,
    ).toBe("p1, which you followed, is gone; it was last in sending.");
  });
});

describe("nextGoneChild: picked child rules", () => {
  test("clears view.gone when the picked child is live again, even with a removed entry", () => {
    const removed: VizRemovedChild = {
      map: "photos",
      key: "p2",
      state: "photos.sending",
      since: 0,
      until: 2,
    };
    expect(
      nextGoneChild({ live: liveWith([childP1], { removed: [removed] }), picked: followed, gone }),
    ).toBeUndefined();
  });

  test("ignores removed entries when nothing is picked", () => {
    const removed: VizRemovedChild = {
      map: "photos",
      key: "p1",
      state: "photos.sending",
      since: 0,
      until: 2,
    };
    expect(
      nextGoneChild({ live: liveWith([], { removed: [removed] }), picked: NO_PICK, gone }),
    ).toEqual(gone);
  });
});
