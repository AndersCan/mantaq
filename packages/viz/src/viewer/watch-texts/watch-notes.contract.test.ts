import { describe, expect, test } from "vite-plus/test";
import type { VizJson, VizLiveChild, VizLiveState, VizRemovedChild } from "../../schema.ts";
import type { ViewState } from "../mount/view-state.ts";
import { nextGoneChild } from "./watch-notes.ts";

const NO_LIVE: ViewState["live"] = JSON.parse("null");
const NO_PICK: ViewState["picked"] = JSON.parse("null");
const NO_LAST: VizLiveState["last"] = JSON.parse("null");
const NOTHING: VizJson = JSON.parse("null");
const EMPTY: VizJson = JSON.parse("{}");

const gone = { map: "photos", key: "p1", text: "p1 was here" };
const followed = { map: "photos", key: "p1" };

interface LiveOfOptions {
  removed?: VizRemovedChild[];
}

function liveOf(children: VizLiveChild[], options: LiveOfOptions = {}): VizLiveState {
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

interface RemovedP1Options {
  until: number;
}

function removedP1(state: string, options: RemovedP1Options): VizRemovedChild {
  return { map: "photos", key: "p1", state, since: 0, until: options.until };
}

const childP1: VizLiveChild = { map: "photos", key: "p1", state: "photos.idle", since: 0 };

describe("nextGoneChild: no live state", () => {
  test("keeps view.gone when view.live is null, even with a picked child", () => {
    expect(nextGoneChild({ live: NO_LIVE, picked: followed, gone })).toEqual(gone);
  });

  test("gives undefined when view.live is null and view.gone is unset", () => {
    expect(nextGoneChild({ live: NO_LIVE, picked: followed, gone: undefined })).toBeUndefined();
  });
});

describe("nextGoneChild: the child is there again", () => {
  test("gives undefined when view.gone's map and key are a live child", () => {
    expect(nextGoneChild({ live: liveOf([childP1]), picked: NO_PICK, gone })).toBeUndefined();
  });

  test("matches map and key together: the same key in another map is not there", () => {
    const other: VizLiveChild = { map: "other", key: "p1", state: "other.idle", since: 0 };
    expect(nextGoneChild({ live: liveOf([other]), picked: NO_PICK, gone })).toEqual(gone);
  });
});

describe("nextGoneChild: the picked child was removed", () => {
  test("names the removed picked child, with its last state's local name", () => {
    expect(
      nextGoneChild({
        live: liveOf([], { removed: [removedP1("photos.sendingPhoto", { until: 3 })] }),
        picked: followed,
        gone: undefined,
      }),
    ).toEqual({
      map: "photos",
      key: "p1",
      text: "p1, which you followed, is gone; it was last in sendingPhoto.",
    });
  });

  test("uses the last removed entry for the picked child", () => {
    expect(
      nextGoneChild({
        live: liveOf([], {
          removed: [
            removedP1("photos.uploading", { until: 2 }),
            removedP1("photos.done", { until: 3 }),
          ],
        }),
        picked: followed,
        gone: undefined,
      }),
    ).toEqual({
      map: "photos",
      key: "p1",
      text: "p1, which you followed, is gone; it was last in done.",
    });
  });

  test("compares a key such as __proto__ as an ordinary key", () => {
    const protoPick = { map: "photos", key: "__proto__" };
    const protoRemoved: VizRemovedChild = {
      map: "photos",
      key: "__proto__",
      state: "photos.sendingPhoto",
      since: 0,
      until: 1,
    };
    expect(
      nextGoneChild({
        live: liveOf([], { removed: [protoRemoved] }),
        picked: protoPick,
        gone: undefined,
      }),
    ).toEqual({
      map: "photos",
      key: "__proto__",
      text: "__proto__, which you followed, is gone; it was last in sendingPhoto.",
    });
  });

  test("ignores a live child in another map with the picked key", () => {
    const other: VizLiveChild = { map: "other", key: "p1", state: "other.idle", since: 0 };
    expect(
      nextGoneChild({
        live: liveOf([other], { removed: [removedP1("photos.sendingPhoto", { until: 3 })] }),
        picked: followed,
        gone: undefined,
      }),
    ).toEqual({
      map: "photos",
      key: "p1",
      text: "p1, which you followed, is gone; it was last in sendingPhoto.",
    });
  });
});

describe("nextGoneChild: both rules hold", () => {
  test("the picked child's rule wins over a gone child that is live again", () => {
    const removedP2: VizRemovedChild = {
      map: "photos",
      key: "p2",
      state: "photos.sendingPhoto",
      since: 0,
      until: 3,
    };
    expect(
      nextGoneChild({
        live: liveOf([childP1], { removed: [removedP2] }),
        picked: { map: "photos", key: "p2" },
        gone,
      }),
    ).toEqual({
      map: "photos",
      key: "p2",
      text: "p2, which you followed, is gone; it was last in sendingPhoto.",
    });
  });
});

describe("nextGoneChild: otherwise view.gone is unchanged", () => {
  test("keeps view.gone when nothing is picked and the child is absent", () => {
    expect(nextGoneChild({ live: liveOf([]), picked: NO_PICK, gone })).toEqual(gone);
  });

  test("gives undefined when view.gone is unset and nothing is picked", () => {
    expect(nextGoneChild({ live: liveOf([]), picked: NO_PICK, gone: undefined })).toBeUndefined();
  });

  test("keeps view.gone when live.removed is absent", () => {
    expect(nextGoneChild({ live: liveOf([]), picked: followed, gone })).toEqual(gone);
  });

  test("keeps view.gone when live.removed is an empty list", () => {
    expect(nextGoneChild({ live: liveOf([], { removed: [] }), picked: followed, gone })).toEqual(
      gone,
    );
  });

  test("keeps view.gone when the removed entry has another key", () => {
    const otherKey: VizRemovedChild = {
      map: "photos",
      key: "p2",
      state: "photos.sendingPhoto",
      since: 0,
      until: 3,
    };
    expect(
      nextGoneChild({ live: liveOf([], { removed: [otherKey] }), picked: followed, gone }),
    ).toEqual(gone);
  });

  test("keeps view.gone when the removed entry has another map (map is compared with ===)", () => {
    const otherMap: VizRemovedChild = {
      map: "Photos",
      key: "p1",
      state: "Photos.sendingPhoto",
      since: 0,
      until: 3,
    };
    expect(
      nextGoneChild({ live: liveOf([], { removed: [otherMap] }), picked: followed, gone }),
    ).toEqual(gone);
  });
});
