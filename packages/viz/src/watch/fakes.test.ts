import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";
import { describe, expect, test } from "vite-plus/test";
import { manualDefer, withoutEvents } from "./fakes.ts";

const approved = event("approved")();
const open = state("open")();
const ready = state("ready")();

function pullRequest(clock: VirtualClock) {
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

describe("withoutEvents", () => {
  test("has no on, and every method reaches the map", () => {
    const clock = VirtualClock();
    const map = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(map);
    expect("on" in old).toBe(false);
    old.spawn("a");
    old.ensure("b");
    old.send("a", approved.create());
    const seen = {
      keys: old.keys(),
      has: old.has("a"),
      size: old.size,
      same: old.get("a") === map.get("a"),
      path: old.snapshot("a")?.path,
    };
    expect(seen).toEqual({ keys: ["a", "b"], has: true, size: 2, same: true, path: ["ready"] });
    old.kill("b");
    expect(map.keys()).toEqual(["a"]);
    old.dispose();
    expect(map.size).toBe(0);
  });

  test("a method replaced on the old map sees the calls made through it", () => {
    const clock = VirtualClock();
    const map = createActorMap(() => pullRequest(clock));
    const old = withoutEvents(map);
    const seen: string[] = [];
    const spawn = old.spawn;
    old.spawn = (key) => {
      seen.push(key);
      spawn(key);
    };
    old.spawn("a");
    expect(seen).toEqual(["a"]);
    expect(map.keys()).toEqual(["a"]);
  });
});

describe("manualDefer", () => {
  test("runs nothing until flush, then every run in order, runs queued meanwhile included", () => {
    const later = manualDefer();
    const ran: string[] = [];
    later.defer(() => ran.push("first"));
    later.defer(() => {
      ran.push("second");
      later.defer(() => ran.push("queued meanwhile"));
    });
    const before = { ran: [...ran], pending: later.pending() };
    later.flush();
    expect({ before, after: { ran, pending: later.pending() } }).toEqual({
      before: { ran: [], pending: 2 },
      after: { ran: ["first", "second", "queued meanwhile"], pending: 0 },
    });
  });
});
