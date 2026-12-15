import { Actor, event, state, VirtualClock } from "@mantaq/core";
import type { VizLiveStep } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { type PartHooks, watchPart } from "./part.ts";

const approved = event("approved")();
const open = state("open")();
const ready = state("ready")();

function machine() {
  return Actor({
    clock: VirtualClock(),
    inputs: [approved],
    states: [open, ready],
    initial: open,
    setup: (builder) => {
      builder.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
    },
  });
}

function recorder() {
  const entries: VizLiveStep[] = [];
  let changes = 0;
  const hooks: PartHooks = {
    entry: (entry) => {
      entries.push(entry);
    },
    changed: () => {
      changes += 1;
    },
  };
  return { hooks, entries, changes: () => changes };
}

describe("watchPart: several watchers and stop", () => {
  test("two watchers on one actor each report every transition", () => {
    const actor = machine();
    const first = recorder();
    const second = recorder();
    watchPart(actor, {
      root: actor,
      part: { kind: "root" },
      hooks: first.hooks,
      context: () => ({}),
    });
    watchPart(actor, {
      root: actor,
      part: { kind: "root" },
      hooks: second.hooks,
      context: () => ({}),
    });
    actor.send(approved.create());
    expect({
      first: { entries: first.entries.length, changes: first.changes() },
      second: { entries: second.entries.length, changes: second.changes() },
    }).toEqual({
      first: { entries: 1, changes: 1 },
      second: { entries: 1, changes: 1 },
    });
  });

  test("stopping one watcher leaves the other reporting", () => {
    const actor = machine();
    const first = recorder();
    const second = recorder();
    const stopFirst = watchPart(actor, {
      root: actor,
      part: { kind: "root" },
      hooks: first.hooks,
      context: () => ({}),
    });
    watchPart(actor, {
      root: actor,
      part: { kind: "root" },
      hooks: second.hooks,
      context: () => ({}),
    });
    stopFirst();
    actor.send(approved.create());
    expect({ first: first.entries.length, second: second.entries.length }).toEqual({
      first: 0,
      second: 1,
    });
  });
});

describe("watchPart: actor ref", () => {
  test("a region entry carries the ref it was given, by value", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: { kind: "region", ref: { region: "review" } },
      hooks: rec.hooks,
      context: () => ({ seen: 1 }),
    });
    actor.send(approved.create());
    expect(rec.entries).toEqual([
      {
        from: "review.open",
        event: "approved",
        to: "review.ready",
        outcome: "transition",
        actor: { region: "review" },
        effects: [],
        context: { seen: 1 },
        error: JSON.parse("null"),
        sent: [],
      },
    ]);
  });
});
