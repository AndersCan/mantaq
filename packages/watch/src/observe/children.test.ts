import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";
import { describe, expect, test } from "vite-plus/test";
import { withoutEvents } from "../fakes.ts";
import type { ChildHooks } from "./children.ts";
import { watchChildren } from "./children.ts";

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

function silentHooks(): ChildHooks {
  return {
    joined: () => {},
    left: () => {},
  };
}

describe("watchChildren", () => {
  test("list() keeps a followed child whose key keys() no longer names, after the listed ones", () => {
    const clock = VirtualClock();
    const inner = createActorMap(() => pullRequest(clock));
    inner.ensure("a");
    inner.ensure("b");
    let visible = ["a", "b"];
    const narrowed = { ...withoutEvents(inner), keys: () => visible };
    const watch = watchChildren({ prs: narrowed }, { hooks: silentHooks() });
    visible = ["a"];
    expect(watch.list()).toEqual([
      { map: "prs", key: "a", state: "prs.open" },
      { map: "prs", key: "b", state: "prs.open" },
    ]);
  });

  test("a map record with no maps lists nothing and stop() is safe to call twice", () => {
    const watch = watchChildren({}, { hooks: silentHooks() });
    expect(watch.list()).toEqual([]);
    watch.stop();
    watch.stop();
    expect(watch.list()).toEqual([]);
  });

  test("a child whose key is still held reports no leave when list() runs again", () => {
    const clock = VirtualClock();
    const prs = createActorMap(() => pullRequest(clock));
    prs.ensure("a");
    const calls: string[] = [];
    const hooks: ChildHooks = {
      joined: () => {
        calls.push("joined");
      },
      left: () => {
        calls.push("left");
      },
    };
    const watch = watchChildren({ prs }, { hooks });
    watch.list();
    watch.list();
    expect(calls).toEqual(["joined"]);
  });
});
