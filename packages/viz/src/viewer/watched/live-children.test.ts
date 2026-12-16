import { describe, expect, test } from "vite-plus/test";
import {
  shiftAfterDrop,
  liveChildren,
  type LiveChildren,
  WATCH_KEPT_REMOVED,
} from "./live-children.ts";

describe("liveChildren edges", () => {
  test("no children before and none now gives nothing", () => {
    expect(liveChildren({ children: [], removed: [] }, { sentChildren: [], at: 4 })).toEqual({
      children: [],
      removed: [],
    });
  });

  test("a repeated pair keeps the first state and the since of the earlier child", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.old", since: 0 }],
      removed: [],
    };
    const result = liveChildren(before, {
      sentChildren: [
        { map: "a", key: "1", state: "s.first" },
        { map: "a", key: "1", state: "s.second" },
      ],
      at: 5,
    });
    expect(result).toEqual({
      children: [{ map: "a", key: "1", state: "s.first", since: 0 }],
      removed: [],
    });
  });

  test("a child kept by its since of 0 is not replaced by options.at", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 0 }],
      removed: [],
    };
    const result = liveChildren(before, {
      sentChildren: [{ map: "a", key: "1", state: "s.x" }],
      at: 8,
    });
    expect(result.children).toEqual([{ map: "a", key: "1", state: "s.x", since: 0 }]);
  });

  test("the same key under another map is a different child", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 2 }],
      removed: [],
    };
    const result = liveChildren(before, {
      sentChildren: [{ map: "b", key: "1", state: "s.x" }],
      at: 6,
    });
    expect(result).toEqual({
      children: [{ map: "b", key: "1", state: "s.x", since: 6 }],
      removed: [{ map: "a", key: "1", state: "s.x", since: 2, until: 6 }],
    });
  });

  test("a new removal on a full removed list drops the oldest entry", () => {
    const before: LiveChildren = {
      children: [{ map: "n", key: "gone", state: "s.idle", since: 2 }],
      removed: Array.from({ length: WATCH_KEPT_REMOVED }, (_, i) => ({
        map: "m",
        key: `k${i}`,
        state: "s.idle",
        since: 0,
        until: 1,
      })),
    };
    const result = liveChildren(before, { sentChildren: [], at: 3 });
    expect(result.removed).toHaveLength(WATCH_KEPT_REMOVED);
    expect(result.removed[0]).toEqual({ map: "m", key: "k1", state: "s.idle", since: 0, until: 1 });
    expect(result.removed.at(-1)).toEqual({
      map: "n",
      key: "gone",
      state: "s.idle",
      since: 2,
      until: 3,
    });
  });
});

describe("shiftAfterDrop edges", () => {
  test("an entry with until one above count is kept with until 1", () => {
    const before: LiveChildren = {
      children: [],
      removed: [{ map: "a", key: "1", state: "s.x", since: 0, until: 4 }],
    };
    expect(shiftAfterDrop(before, { count: 3 })).toEqual({
      children: [],
      removed: [{ map: "a", key: "1", state: "s.x", since: 0, until: 1 }],
    });
  });

  test("a child at since equal to count goes to 0 and one below count stays at 0", () => {
    const before: LiveChildren = {
      children: [
        { map: "a", key: "1", state: "s.x", since: 3 },
        { map: "b", key: "2", state: "t.y", since: 1 },
      ],
      removed: [],
    };
    expect(shiftAfterDrop(before, { count: 3 }).children).toEqual([
      { map: "a", key: "1", state: "s.x", since: 0 },
      { map: "b", key: "2", state: "t.y", since: 0 },
    ]);
  });

  test("an empty before gives an empty result", () => {
    expect(shiftAfterDrop({ children: [], removed: [] }, { count: 2 })).toEqual({
      children: [],
      removed: [],
    });
  });
});
