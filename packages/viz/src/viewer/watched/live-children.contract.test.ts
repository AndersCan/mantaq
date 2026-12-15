import { describe, expect, test } from "vite-plus/test";
import type { VizChild } from "../../schema.ts";
import {
  shiftAfterDrop,
  liveChildren,
  type LiveChildren,
  WATCH_KEPT_REMOVED,
} from "./live-children.ts";

describe("liveChildren", () => {
  test("the first of a repeated map and key is the child; the later ones are dropped", () => {
    const sentChildren: VizChild[] = [
      { map: "a", key: "1", state: "s.first" },
      { map: "a", key: "1", state: "s.second" },
      { map: "a", key: "2", state: "s.third" },
    ];
    const result = liveChildren({ children: [], removed: [] }, { sentChildren, at: 4 });
    expect(result).toEqual({
      children: [
        { map: "a", key: "1", state: "s.first", since: 4 },
        { map: "a", key: "2", state: "s.third", since: 4 },
      ],
      removed: [],
    });
  });

  test("children get one entry per child of now, in that order, with map, key and state from now", () => {
    const before: LiveChildren = {
      children: [
        { map: "a", key: "1", state: "s.old", since: 2 },
        { map: "b", key: "x", state: "t.idle", since: 3 },
      ],
      removed: [],
    };
    const sentChildren: VizChild[] = [
      { map: "b", key: "x", state: "t.busy" },
      { map: "a", key: "1", state: "s.new" },
    ];
    const result = liveChildren(before, { sentChildren, at: 7 });
    expect(result.children).toEqual([
      { map: "b", key: "x", state: "t.busy", since: 3 },
      { map: "a", key: "1", state: "s.new", since: 2 },
    ]);
  });

  test("since is the since of the same child in before, or options.at for a child before did not have", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.old", since: 2 }],
      removed: [],
    };
    const sentChildren: VizChild[] = [
      { map: "a", key: "1", state: "s.old" },
      { map: "a", key: "2", state: "s.old" },
    ];
    const result = liveChildren(before, { sentChildren, at: 7 });
    expect(result).toEqual({
      children: [
        { map: "a", key: "1", state: "s.old", since: 2 },
        { map: "a", key: "2", state: "s.old", since: 7 },
      ],
      removed: [],
    });
  });

  test("removed gets one entry per child of before that now lacks, in before order, with until at options.at", () => {
    const before: LiveChildren = {
      children: [
        { map: "a", key: "1", state: "s.x", since: 2 },
        { map: "b", key: "2", state: "t.y", since: 3 },
        { map: "c", key: "3", state: "u.z", since: 5 },
      ],
      removed: [],
    };
    const sentChildren: VizChild[] = [{ map: "b", key: "2", state: "t.y" }];
    const result = liveChildren(before, { sentChildren, at: 9 });
    expect(result).toEqual({
      children: [{ map: "b", key: "2", state: "t.y", since: 3 }],
      removed: [
        { map: "a", key: "1", state: "s.x", since: 2, until: 9 },
        { map: "c", key: "3", state: "u.z", since: 5, until: 9 },
      ],
    });
  });

  test("removed starts as before.removed as it was, and the new removals come after it", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 2 }],
      removed: [{ map: "z", key: "0", state: "v.old", since: 0, until: 1 }],
    };
    const result = liveChildren(before, { sentChildren: [], at: 6 });
    expect(result.removed).toEqual([
      { map: "z", key: "0", state: "v.old", since: 0, until: 1 },
      { map: "a", key: "1", state: "s.x", since: 2, until: 6 },
    ]);
  });

  test("over WATCH_KEPT_REMOVED removed entries, only the last WATCH_KEPT_REMOVED are kept", () => {
    const before: LiveChildren = {
      children: Array.from({ length: WATCH_KEPT_REMOVED + 1 }, (_, i) => ({
        map: "m",
        key: `k${i}`,
        state: "s.idle",
        since: 1,
      })),
      removed: [],
    };
    const result = liveChildren(before, { sentChildren: [], at: 9 });
    expect(result.removed).toEqual(
      Array.from({ length: WATCH_KEPT_REMOVED }, (_, i) => {
        const next = i + 1;
        return { map: "m", key: `k${next}`, state: "s.idle", since: 1, until: 9 };
      }),
    );
  });

  test("before.removed already over WATCH_KEPT_REMOVED with no new removal is trimmed to the last WATCH_KEPT_REMOVED", () => {
    const before: LiveChildren = {
      children: [],
      removed: Array.from({ length: WATCH_KEPT_REMOVED + 1 }, (_, i) => ({
        map: "m",
        key: `k${i}`,
        state: "s.idle",
        since: 0,
        until: i + 1,
      })),
    };
    const result = liveChildren(before, { sentChildren: [], at: 9 });
    expect(result.removed).toEqual(
      Array.from({ length: WATCH_KEPT_REMOVED }, (_, i) => {
        const next = i + 1;
        return { map: "m", key: `k${next}`, state: "s.idle", since: 0, until: next + 1 };
      }),
    );
  });

  test("exactly WATCH_KEPT_REMOVED removed entries are all kept", () => {
    const before: LiveChildren = {
      children: Array.from({ length: WATCH_KEPT_REMOVED }, (_, i) => ({
        map: "m",
        key: `k${i}`,
        state: "s.idle",
        since: 1,
      })),
      removed: [],
    };
    const result = liveChildren(before, { sentChildren: [], at: 9 });
    expect(result.removed).toEqual(
      Array.from({ length: WATCH_KEPT_REMOVED }, (_, i) => ({
        map: "m",
        key: `k${i}`,
        state: "s.idle",
        since: 1,
        until: 9,
      })),
    );
  });

  test("a child removed and added again under its key between two messages stays the same child", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 2 }],
      removed: [],
    };
    const sentChildren: VizChild[] = [{ map: "a", key: "1", state: "s.y" }];
    const result = liveChildren(before, { sentChildren, at: 8 });
    expect(result).toEqual({
      children: [{ map: "a", key: "1", state: "s.y", since: 2 }],
      removed: [],
    });
  });

  test("map and key given as __proto__, constructor or toString are ordinary keys", () => {
    const before: LiveChildren = {
      children: [{ map: "constructor", key: "toString", state: "s.old", since: 1 }],
      removed: [],
    };
    const sentChildren: VizChild[] = [
      { map: "__proto__", key: "constructor", state: "s.a" },
      { map: "toString", key: "__proto__", state: "s.b" },
      { map: "__proto__", key: "constructor", state: "s.dup" },
    ];
    const result = liveChildren(before, { sentChildren, at: 3 });
    expect(result).toEqual({
      children: [
        { map: "__proto__", key: "constructor", state: "s.a", since: 3 },
        { map: "toString", key: "__proto__", state: "s.b", since: 3 },
      ],
      removed: [{ map: "constructor", key: "toString", state: "s.old", since: 1, until: 3 }],
    });
  });

  test("leaves before unchanged", () => {
    const before: LiveChildren = {
      children: [
        { map: "a", key: "1", state: "s.x", since: 2 },
        { map: "b", key: "2", state: "t.y", since: 3 },
      ],
      removed: [{ map: "z", key: "0", state: "v.old", since: 0, until: 1 }],
    };
    const copy = structuredClone(before);
    liveChildren(before, { sentChildren: [{ map: "b", key: "2", state: "t.y" }], at: 9 });
    expect(before).toEqual(copy);
  });

  test("returns new arrays, not before's", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 2 }],
      removed: [],
    };
    const result = liveChildren(before, {
      sentChildren: [{ map: "a", key: "1", state: "s.x" }],
      at: 9,
    });
    expect(result.children).not.toBe(before.children);
    expect(result.removed).not.toBe(before.removed);
  });
});

describe("shiftAfterDrop", () => {
  test("count 0 gives equal copies of before's entries", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 2 }],
      removed: [{ map: "b", key: "2", state: "t.y", since: 1, until: 4 }],
    };
    expect(shiftAfterDrop(before, { count: 0 })).toEqual(before);
  });

  test("each children since is lowered by count, never below 0", () => {
    const before: LiveChildren = {
      children: [
        { map: "a", key: "1", state: "s.x", since: 5 },
        { map: "b", key: "2", state: "t.y", since: 2 },
      ],
      removed: [],
    };
    expect(shiftAfterDrop(before, { count: 3 })).toEqual({
      children: [
        { map: "a", key: "1", state: "s.x", since: 2 },
        { map: "b", key: "2", state: "t.y", since: 0 },
      ],
      removed: [],
    });
  });

  test("a removed entry whose until is count or less is dropped; the others keep their order", () => {
    const before: LiveChildren = {
      children: [],
      removed: [
        { map: "a", key: "1", state: "s.x", since: 1, until: 2 },
        { map: "b", key: "2", state: "t.y", since: 2, until: 3 },
        { map: "c", key: "3", state: "u.z", since: 4, until: 6 },
      ],
    };
    expect(shiftAfterDrop(before, { count: 3 })).toEqual({
      children: [],
      removed: [{ map: "c", key: "3", state: "u.z", since: 1, until: 3 }],
    });
  });

  test("a removed entry with until above count gets until and since lowered by count, never below 0", () => {
    const before: LiveChildren = {
      children: [],
      removed: [
        { map: "a", key: "1", state: "s.x", since: 1, until: 5 },
        { map: "b", key: "2", state: "t.y", since: 0, until: 4 },
      ],
    };
    expect(shiftAfterDrop(before, { count: 2 })).toEqual({
      children: [],
      removed: [
        { map: "a", key: "1", state: "s.x", since: 0, until: 3 },
        { map: "b", key: "2", state: "t.y", since: 0, until: 2 },
      ],
    });
  });

  test("returns new arrays and new entries, not before's", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 5 }],
      removed: [{ map: "b", key: "2", state: "t.y", since: 1, until: 9 }],
    };
    const result = shiftAfterDrop(before, { count: 1 });
    expect(result.children).not.toBe(before.children);
    expect(result.children[0]).not.toBe(before.children[0]);
    expect(result.removed).not.toBe(before.removed);
    expect(result.removed[0]).not.toBe(before.removed[0]);
  });

  test("leaves before unchanged", () => {
    const before: LiveChildren = {
      children: [{ map: "a", key: "1", state: "s.x", since: 5 }],
      removed: [{ map: "b", key: "2", state: "t.y", since: 1, until: 9 }],
    };
    const copy = structuredClone(before);
    shiftAfterDrop(before, { count: 2 });
    expect(before).toEqual(copy);
  });
});
