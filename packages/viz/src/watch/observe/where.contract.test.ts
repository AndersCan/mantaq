import { Actor, type AnyActor, state, VirtualClock } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import type { VizChild, VizJson } from "../../schema.ts";
import type { ContextReader } from "./part.ts";
import { whereOf } from "./where.ts";

const clock = VirtualClock();

/** A machine with one state, no regions, no payload. */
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

/** A machine in state `name` with the given regions. */
function withRegions(name: string, regions: Record<string, AnyActor>): AnyActor {
  const only = state(name)();
  return Actor({
    clock,
    context: {},
    inputs: [],
    internal: [],
    states: [only],
    initial: only,
    regions,
    setup: () => {},
  });
}

/** A machine whose one state carries `payload`. */
function holding(payload: unknown): AnyActor {
  const holder = state("holder")<unknown>();
  return Actor({
    clock,
    context: {},
    inputs: [],
    internal: [],
    states: [holder],
    initial: { state: holder, payload },
    setup: () => {},
  });
}

const fixedContext: VizJson = { depth: 3 };
const reader: ContextReader = () => fixedContext;
const NULL: VizJson = JSON.parse("null");

describe("whereOf", () => {
  test("gives the five keys, state, regions, children, context and payload, in that order", () => {
    const root = leaf("idle");
    const result = whereOf(root, { actors: {}, children: [], context: reader });
    expect(Object.keys(result)).toEqual(["state", "regions", "children", "context", "payload"]);
  });

  test("a machine with no regions, no maps and no payload reads as state, {}, [], context, null", () => {
    const root = leaf("idle");
    const result = whereOf(root, { actors: {}, children: [], context: reader });
    expect(result).toEqual({
      state: "idle",
      regions: {},
      children: [],
      context: { depth: 3 },
      payload: NULL,
    });
  });

  test("regions list nested region paths sorted by path, each as path -> path.state name", () => {
    const deep = leaf("sendingPhoto");
    const upload = withRegions("uploading", { inner: deep });
    const other = leaf("waiting");
    const root = withRegions("watching", { upload, other });
    const result = whereOf(root, { actors: {}, children: [], context: reader });
    expect(result.regions).toEqual({
      other: "other.waiting",
      upload: "upload.uploading",
      "upload.inner": "upload.inner.sendingPhoto",
    });
  });

  test("other actors come after the regions, each as name -> name.state name, in the given order", () => {
    const root = leaf("watching");
    const actors = { zeta: leaf("zz"), alpha: leaf("aa") };
    const result = whereOf(root, { actors, children: [], context: reader });
    expect(Object.keys(result.regions)).toEqual(["zeta", "alpha"]);
    expect(result.regions).toEqual({ zeta: "zeta.zz", alpha: "alpha.aa" });
  });

  test("regions of a root with regions and other actors list the regions first, then the actors", () => {
    const upload = leaf("uploading");
    const root = withRegions("watching", { upload });
    const result = whereOf(root, {
      actors: { photos: leaf("ready") },
      children: [],
      context: reader,
    });
    expect(Object.keys(result.regions)).toEqual(["upload", "photos"]);
    expect(result.regions).toEqual({ upload: "upload.uploading", photos: "photos.ready" });
  });

  test("children are a new array of new objects with the same map, key and state, in the given order", () => {
    const children: VizChild[] = [
      { map: "photos", key: "b", state: "photos.sendingPhoto" },
      { map: "photos", key: "a", state: "photos.done" },
    ];
    const root = leaf("watching");
    const result = whereOf(root, { actors: {}, children, context: reader });
    expect({
      children: result.children,
      sameArray: result.children === children,
      sameObjects: [result.children[0] === children[0], result.children[1] === children[1]],
    }).toEqual({
      children: [
        { map: "photos", key: "b", state: "photos.sendingPhoto" },
        { map: "photos", key: "a", state: "photos.done" },
      ],
      sameArray: false,
      sameObjects: [false, false],
    });
  });

  test("context is the value the reader gives for the root", () => {
    const root = leaf("idle");
    const seen: AnyActor<unknown>[] = [];
    const spy: ContextReader = (given) => {
      seen.push(given);
      return { open: 2, tags: ["a"] };
    };
    const result = whereOf(root, { actors: {}, children: [], context: spy });
    expect({ context: result.context, calls: seen.length, root: seen[0] === root }).toEqual({
      context: { open: 2, tags: ["a"] },
      calls: 1,
      root: true,
    });
  });

  test("the payload is the root's payload as JSON", () => {
    const root = holding({ n: 2, tags: ["x"] });
    const result = whereOf(root, { actors: {}, children: [], context: reader });
    expect(result.payload).toEqual({ n: 2, tags: ["x"] });
  });

  test("a payload field that is undefined is left out of the JSON payload", () => {
    const root = holding({ a: undefined, b: 1 });
    const result = whereOf(root, { actors: {}, children: [], context: reader });
    expect(result.payload).toEqual({ b: 1 });
  });

  test("a payload that holds a function reads as null", () => {
    const root = holding({ run: () => 1 });
    const result = whereOf(root, { actors: {}, children: [], context: reader });
    expect(result.payload).toBe(NULL);
  });

  test("a payload that cannot be written as JSON (a cycle, a BigInt) reads as null", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    const cyclic = whereOf(holding(loop), { actors: {}, children: [], context: reader });
    const big = whereOf(holding({ n: BigInt(1) }), { actors: {}, children: [], context: reader });
    expect({ cyclic: cyclic.payload, big: big.payload }).toEqual({ cyclic: NULL, big: NULL });
  });

  test("falsy payloads other than undefined are kept: 0 and false", () => {
    const zero = whereOf(holding(0), { actors: {}, children: [], context: reader });
    const off = whereOf(holding(false), { actors: {}, children: [], context: reader });
    expect({ zero: zero.payload, off: off.payload }).toEqual({ zero: 0, off: false });
  });

  test("it changes nothing and fires no change or transition hook", () => {
    const root = leaf("idle");
    let changes = 0;
    let transitions = 0;
    root.on("change", {
      fn: () => {
        changes += 1;
      },
    });
    root.on("transition", {
      fn: () => {
        transitions += 1;
      },
    });
    changes = 0; // core calls a new change listener once at once
    whereOf(root, { actors: {}, children: [], context: reader });
    expect({ changes, transitions, state: root.state.name }).toEqual({
      changes: 0,
      transitions: 0,
      state: "idle",
    });
  });

  test("a region path and an other actor with the same name: the other actor's entry wins", () => {
    const root = withRegions("watching", { upload: leaf("uploading") });
    const result = whereOf(root, {
      actors: { upload: leaf("ready") },
      children: [],
      context: reader,
    });
    expect(result.regions).toEqual({ upload: "upload.ready" });
  });

  test("children are copied as { map, key, state } only; other fields are dropped", () => {
    const wide = { map: "photos", key: "a", state: "photos.done", extra: 1 };
    const children: VizChild[] = [wide];
    const root = leaf("watching");
    const result = whereOf(root, { actors: {}, children, context: reader });
    expect(result.children).toEqual([{ map: "photos", key: "a", state: "photos.done" }]);
  });

  test("a throw from options.context propagates to the caller", () => {
    const root = leaf("idle");
    const broken: ContextReader = () => JSON.parse("{");
    expect(() => whereOf(root, { actors: {}, children: [], context: broken })).toThrow(
      "Expected property name or '}' in JSON at position 1",
    );
  });
});
