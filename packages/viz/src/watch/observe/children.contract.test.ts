import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";
import { describe, expect, test } from "vite-plus/test";
import { withoutEvents } from "../fakes.ts";
import type { ChildHooks } from "./children.ts";
import { watchChildren } from "./children.ts";
import type { ObservedPart } from "./part.ts";

const approved = event("approved")();
const open = state("open")();
const ready = state("ready")();

type Clock = ReturnType<typeof VirtualClock>;

function pullRequest(clock: Clock) {
  return Actor({
    clock,
    inputs: [approved],
    states: [open, ready],
    initial: open,
    setup: (machine) => {
      machine.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
    },
  });
}

type Call =
  | { hook: "joined"; part: ObservedPart; state: string }
  | { hook: "left"; child: { map: string; key: string; state: string } };

function recorder() {
  const calls: Call[] = [];
  const hooks: ChildHooks = {
    joined: (actor, part) => {
      calls.push({ hook: "joined", part, state: actor.state.name });
    },
    left: (child) => {
      calls.push({ hook: "left", child });
    },
  };
  return { calls, hooks };
}

describe("watchChildren contract", () => {
  test("at the call, a child a map already holds joins, maps in the record's key order", () => {
    const clock = VirtualClock();
    const prs = createActorMap(() => pullRequest(clock));
    prs.ensure("b");
    prs.ensure("a");
    const reviews = createActorMap(() => pullRequest(clock));
    reviews.ensure("c");
    const { calls, hooks } = recorder();
    watchChildren({ reviews, prs }, { hooks });
    expect(calls).toEqual([
      { hook: "joined", part: { kind: "child", ref: { map: "reviews", key: "c" } }, state: "open" },
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "b" } }, state: "open" },
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" },
    ]);
  });

  test("a map with on: a spawn joins the child and a remove leaves it, reading its state then", () => {
    const clock = VirtualClock();
    const prs = createActorMap(() => pullRequest(clock));
    const { calls, hooks } = recorder();
    watchChildren({ prs }, { hooks });
    prs.ensure("a");
    prs.send("a", approved.create());
    prs.kill("a");
    expect(calls).toEqual([
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" },
      { hook: "left", child: { map: "prs", key: "a", state: "prs.ready" } },
    ]);
  });

  test("a replaced child leaves before its successor joins", () => {
    const clock = VirtualClock();
    const prs = createActorMap(() => pullRequest(clock));
    const { calls, hooks } = recorder();
    watchChildren({ prs }, { hooks });
    prs.ensure("a");
    prs.kill("a");
    prs.ensure("a");
    expect(calls).toEqual([
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" },
      { hook: "left", child: { map: "prs", key: "a", state: "prs.open" } },
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" },
    ]);
  });

  test("a map with on is not patched, even with patchMapsWithoutOn true", () => {
    const clock = VirtualClock();
    const prs = createActorMap(() => pullRequest(clock));
    // oxlint-disable typescript/unbound-method -- identity checks only; nothing is called
    const spawnBefore = prs.spawn;
    const ensureBefore = prs.ensure;
    const killBefore = prs.kill;
    // oxlint-enable typescript/unbound-method
    const { hooks } = recorder();
    watchChildren({ prs }, { hooks, patchMapsWithoutOn: true });
    expect([
      prs.spawn === spawnBefore,
      prs.ensure === ensureBefore,
      prs.kill === killBefore,
    ]).toEqual([true, true, true]);
  });

  test("patchMapsWithoutOn true: spawn, ensure and kill of a map without on sync their key", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(inner);
    const { calls, hooks } = recorder();
    watchChildren({ prs: old }, { hooks, patchMapsWithoutOn: true });
    old.spawn("a");
    old.send("a", approved.create());
    old.ensure("b");
    old.kill("a");
    expect(calls).toEqual([
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" },
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "b" } }, state: "open" },
      { hook: "left", child: { map: "prs", key: "a", state: "prs.ready" } },
    ]);
  });

  test("patchMapsWithoutOn true: a throw from the original propagates, and nothing is synced", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(inner);
    old.spawn = (key: string): void => {
      inner.spawn(key);
      JSON.parse("{");
    };
    const { calls, hooks } = recorder();
    watchChildren({ prs: old }, { hooks, patchMapsWithoutOn: true });
    expect(() => old.spawn("a")).toThrow(SyntaxError);
    expect(calls).toEqual([]);
  });

  test("patchMapsWithoutOn true: a throw from a hook is caught there and never reaches the caller", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(inner);
    const calls: string[] = [];
    const hooks: ChildHooks = {
      joined: () => {
        calls.push("joined");
        JSON.parse("{");
      },
      left: () => {
        calls.push("left");
      },
    };
    watchChildren({ prs: old }, { hooks, patchMapsWithoutOn: true });
    expect(() => old.ensure("a")).not.toThrow();
    expect([inner.keys(), calls]).toEqual([["a"], ["joined"]]);
  });

  test("patchMapsWithoutOn false: a map without on is not patched, and only list() syncs it", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(inner);
    const spawnBefore = old.spawn;
    const { calls, hooks } = recorder();
    const watch = watchChildren({ prs: old }, { hooks });
    old.spawn("a");
    expect(old.spawn === spawnBefore).toBe(true);
    expect(calls).toEqual([]);
    const listed = watch.list();
    expect([listed, calls]).toEqual([
      [{ map: "prs", key: "a", state: "prs.open" }],
      [{ hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" }],
    ]);
  });

  test("list() returns maps in the record's key order, each in its keys() order", () => {
    const clock = VirtualClock();
    const reviews = withoutEvents(createActorMap(() => pullRequest(clock)));
    const prs = withoutEvents(createActorMap(() => pullRequest(clock)));
    const { hooks } = recorder();
    const watch = watchChildren({ reviews, prs }, { hooks });
    reviews.spawn("c");
    prs.spawn("b");
    prs.spawn("a");
    expect(watch.list()).toEqual([
      { map: "reviews", key: "c", state: "reviews.open" },
      { map: "prs", key: "b", state: "prs.open" },
      { map: "prs", key: "a", state: "prs.open" },
    ]);
  });

  test("list() syncs followed children in the order they joined, then every key of every map", () => {
    const clock = VirtualClock();
    const first = withoutEvents(createActorMap(() => pullRequest(clock)));
    const second = withoutEvents(createActorMap(() => pullRequest(clock)));
    const { calls, hooks } = recorder();
    const watch = watchChildren({ m: first, n: second }, { hooks });
    second.spawn("q");
    expect(watch.list()).toEqual([{ map: "n", key: "q", state: "n.open" }]);
    first.spawn("p");
    expect(watch.list()).toEqual([
      { map: "m", key: "p", state: "m.open" },
      { map: "n", key: "q", state: "n.open" },
    ]);
    second.kill("q");
    first.kill("p");
    expect(watch.list()).toEqual([]);
    expect(calls).toEqual([
      { hook: "joined", part: { kind: "child", ref: { map: "n", key: "q" } }, state: "open" },
      { hook: "joined", part: { kind: "child", ref: { map: "m", key: "p" } }, state: "open" },
      { hook: "left", child: { map: "n", key: "q", state: "n.open" } },
      { hook: "left", child: { map: "m", key: "p", state: "m.open" } },
    ]);
  });

  test("list() does not join a child that is already followed", () => {
    const clock = VirtualClock();
    const prs = createActorMap(() => pullRequest(clock));
    prs.ensure("a");
    const { calls, hooks } = recorder();
    const watch = watchChildren({ prs }, { hooks });
    const listed = watch.list();
    expect([listed, calls]).toEqual([
      [{ map: "prs", key: "a", state: "prs.open" }],
      [{ hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" }],
    ]);
  });

  test("stop() removes every listener it added, so no hook runs after it", () => {
    const clock = VirtualClock();
    const prs = createActorMap(() => pullRequest(clock));
    const { calls, hooks } = recorder();
    const watch = watchChildren({ prs }, { hooks });
    watch.stop();
    prs.ensure("a");
    prs.kill("a");
    expect(calls).toEqual([]);
  });

  test("stop() puts back each replaced method the map still holds", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(inner);
    const spawnBefore = old.spawn;
    const ensureBefore = old.ensure;
    const killBefore = old.kill;
    const { hooks } = recorder();
    const watch = watchChildren({ prs: old }, { hooks, patchMapsWithoutOn: true });
    watch.stop();
    expect([
      old.spawn === spawnBefore,
      old.ensure === ensureBefore,
      old.kill === killBefore,
    ]).toEqual([true, true, true]);
  });

  test("stop() leaves a method the map no longer holds as replaced", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(inner);
    const spawnBefore = old.spawn;
    const { hooks } = recorder();
    const watch = watchChildren({ prs: old }, { hooks, patchMapsWithoutOn: true });
    function mine(key: string): void {
      inner.ensure(key);
    }
    old.kill = mine;
    watch.stop();
    expect([old.spawn === spawnBefore, old.kill === mine]).toEqual([true, true]);
  });

  test("a second stop() does nothing", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(inner);
    const spawnBefore = old.spawn;
    const { calls, hooks } = recorder();
    const watch = watchChildren({ prs: old }, { hooks, patchMapsWithoutOn: true });
    watch.stop();
    watch.stop();
    old.spawn("a");
    expect([old.spawn === spawnBefore, calls]).toEqual([true, []]);
  });

  test("patchMapsWithoutOn false: the call syncs a map without on, and later changes wait for list()", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    inner.ensure("a");
    const old = withoutEvents(inner);
    const { calls, hooks } = recorder();
    const watch = watchChildren({ prs: old }, { hooks });
    expect(calls).toEqual([
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" },
    ]);
    old.spawn("b");
    expect(calls).toHaveLength(1);
    watch.list();
    expect(calls).toEqual([
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" },
      { hook: "joined", part: { kind: "child", ref: { map: "prs", key: "b" } }, state: "open" },
    ]);
  });

  test("a throw from a hook at the call is caught, and the sync goes on", () => {
    const clock = VirtualClock();
    const first = createActorMap(() => pullRequest(clock));
    first.ensure("a");
    const second = createActorMap(() => pullRequest(clock));
    second.ensure("b");
    const joined: ObservedPart[] = [];
    const hooks: ChildHooks = {
      joined: (_actor, part) => {
        joined.push(part);
        JSON.parse("{");
      },
      left: () => {},
    };
    expect(() => watchChildren({ first, second }, { hooks })).not.toThrow();
    expect(joined).toEqual([
      { kind: "child", ref: { map: "first", key: "a" } },
      { kind: "child", ref: { map: "second", key: "b" } },
    ]);
  });

  test("after stop(), list() returns [] and syncs nothing", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    inner.ensure("a");
    const old = withoutEvents(inner);
    const { calls, hooks } = recorder();
    const watch = watchChildren({ prs: old }, { hooks });
    watch.stop();
    old.spawn("b");
    expect([watch.list(), calls]).toEqual([
      [],
      [{ hook: "joined", part: { kind: "child", ref: { map: "prs", key: "a" } }, state: "open" }],
    ]);
  });
});
