import { Actor, type AnyActor, state, VirtualClock } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import type { VizChild } from "../../schema.ts";
import { whereOf } from "./where.ts";

const clock = VirtualClock();

function leaf(name: string): AnyActor {
  const only = state(name)();
  return Actor({
    clock,
    context: {},
    inputs: [],
    internal: [],
    states: [only],
    initial: only,
    setup: () => {},
  });
}

function reader() {
  return { depth: 1 };
}

describe("whereOf", () => {
  test("other actors read as name -> name.state, and the root is not listed as a region", () => {
    const root = leaf("watching");
    const result = whereOf(root, {
      actors: { photos: leaf("ready") },
      children: [],
      context: reader,
    });
    expect({ state: result.state, regions: result.regions }).toEqual({
      state: "watching",
      regions: { photos: "photos.ready" },
    });
  });

  test("children with no entries read as an empty array, not the input array", () => {
    const children: VizChild[] = [];
    const result = whereOf(leaf("idle"), { actors: {}, children, context: reader });
    expect({ children: result.children, same: result.children === children }).toEqual({
      children: [],
      same: false,
    });
  });
});
