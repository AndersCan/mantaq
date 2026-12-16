import { Actor, event, state, VirtualClock } from "@mantaq/core";
import type { VizLiveStep } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { messageOf } from "../parts/message-of.ts";
import { type ObservedPart, type PartHooks, watchPart } from "./part.ts";

const approved = event("approved")();
const broken = event("broken")();
const nudged = event("nudged")();
const open = state("open")();
const ready = state("ready")();

/** Open -> ready on `approved`; `nudged` is taken in open without moving; `broken` throws inside its handler, which sends the actor to core's `__error`. */
function machine() {
  return Actor({
    clock: VirtualClock(),
    inputs: [approved, broken, nudged],
    states: [open, ready],
    initial: open,
    setup: (builder) => {
      builder.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
      builder.state(open).on(nudged, { to: [open], handler: () => ({}) });
      builder.state(open).on(broken, {
        to: [open],
        handler: () => {
          JSON.parse("{");
          return { state: open };
        },
      });
    },
  });
}

/** The text of the error `broken` throws, as messageOf reports it. */
function brokenText(): string {
  try {
    JSON.parse("{");
  } catch (caught: unknown) {
    return messageOf(caught);
  }
  return "";
}

function recorder(onEntry?: () => void) {
  const entries: VizLiveStep[] = [];
  const log: string[] = [];
  let changes = 0;
  const hooks: PartHooks = {
    entry: (entry) => {
      entries.push(entry);
      log.push(`entry:${entry.outcome}`);
      onEntry?.();
    },
    changed: () => {
      changes += 1;
      log.push("changed");
    },
  };
  return { hooks, entries, log, changes: () => changes };
}

const root: ObservedPart = { kind: "root" };

/** The `error` of an entry that reports none. */
const noError: VizLiveStep["error"] = JSON.parse("null");

describe("watchPart: entries and change", () => {
  test("a root transition reports from, event, to, outcome, effects, context, error null, sent, and no actor; change fires once", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: root,
      hooks: rec.hooks,
      context: () => ({ tag: "ctx" }),
    });
    actor.send(approved.create());
    expect({ entries: rec.entries, changes: rec.changes() }).toEqual({
      entries: [
        {
          from: "open",
          event: "approved",
          to: "ready",
          outcome: "transition",
          effects: [],
          context: { tag: "ctx" },
          error: noError,
          sent: [],
        },
      ],
      changes: 1,
    });
  });

  test("entry keys come in the documented order, and a root entry has no actor key", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, { root: actor, part: root, hooks: rec.hooks, context: () => ({}) });
    actor.send(approved.create());
    expect(Object.keys(rec.entries[0] ?? {})).toEqual([
      "from",
      "event",
      "to",
      "outcome",
      "effects",
      "context",
      "error",
      "sent",
    ]);
  });

  test("an event a handler takes without moving reports outcome stay with from equal to to", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, { root: actor, part: root, hooks: rec.hooks, context: () => ({}) });
    actor.send(nudged.create());
    expect(rec.entries).toEqual([
      {
        from: "open",
        event: "nudged",
        to: "open",
        outcome: "stay",
        effects: [],
        context: {},
        error: noError,
        sent: [],
      },
    ]);
  });

  test("an event no state handles makes no entry: core reports no transition", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, { root: actor, part: root, hooks: rec.hooks, context: () => ({}) });
    actor.send(approved.create());
    actor.send(approved.create());
    expect(rec.entries.map((entry) => entry.to)).toEqual(["ready"]);
  });

  test("a core error reports from the state it threw in, outcome stay, effects [], error as messageOf gives it", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: root,
      hooks: rec.hooks,
      context: () => ({ tag: "ctx" }),
    });
    actor.send(broken.create());
    expect(rec.entries).toEqual([
      {
        from: "open",
        event: "broken",
        to: "__error",
        outcome: "stay",
        effects: [],
        context: { tag: "ctx" },
        error: brokenText(),
        sent: [],
      },
    ]);
  });

  test("context is read by the reader as each entry is made, with the root actor", () => {
    const actor = machine();
    const rec = recorder();
    const roots: boolean[] = [];
    let reads = 0;
    watchPart(actor, {
      root: actor,
      part: root,
      hooks: rec.hooks,
      context: (seen) => {
        reads += 1;
        roots.push(seen === actor);
        return { reads };
      },
    });
    actor.send(nudged.create());
    actor.send(approved.create());
    expect({
      contexts: rec.entries.map((entry) => entry.context),
      roots,
    }).toEqual({
      contexts: [{ reads: 1 }, { reads: 2 }],
      roots: [true, true],
    });
  });

  test("a hook runs inside core's listener: the entry is reported before send returns, then change", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, { root: actor, part: root, hooks: rec.hooks, context: () => ({}) });
    actor.send(approved.create());
    rec.log.push("sent");
    expect(rec.log).toEqual(["entry:transition", "changed", "sent"]);
  });
});

describe("watchPart: parts and prefixes", () => {
  test("a region's state ids are prefixed with its dotted path, and its entry carries the actor ref", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: { kind: "region", ref: { region: "review.checks" } },
      hooks: rec.hooks,
      context: () => ({}),
    });
    actor.send(approved.create());
    expect(rec.entries).toEqual([
      {
        from: "review.checks.open",
        event: "approved",
        to: "review.checks.ready",
        outcome: "transition",
        actor: { region: "review.checks" },
        effects: [],
        context: {},
        error: noError,
        sent: [],
      },
    ]);
  });

  test("a region entry keeps the documented key order, with actor between outcome and effects", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: { kind: "region", ref: { region: "review" } },
      hooks: rec.hooks,
      context: () => ({}),
    });
    actor.send(approved.create());
    expect(Object.keys(rec.entries[0] ?? {})).toEqual([
      "from",
      "event",
      "to",
      "outcome",
      "actor",
      "effects",
      "context",
      "error",
      "sent",
    ]);
  });

  test("another actor's state ids are prefixed with its name", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: { kind: "actor", ref: { region: "other" } },
      hooks: rec.hooks,
      context: () => ({}),
    });
    actor.send(approved.create());
    expect(rec.entries.map((entry) => [entry.from, entry.to])).toEqual([
      ["other.open", "other.ready"],
    ]);
  });

  test("a child's state ids are prefixed with its map name, and its entry carries map and key", () => {
    const actor = machine();
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: { kind: "child", ref: { map: "reviews", key: "a" } },
      hooks: rec.hooks,
      context: () => ({}),
    });
    actor.send(broken.create());
    expect(rec.entries).toEqual([
      {
        from: "reviews.open",
        event: "broken",
        to: "reviews.__error",
        outcome: "stay",
        actor: { map: "reviews", key: "a" },
        effects: [],
        context: {},
        error: brokenText(),
        sent: [],
      },
    ]);
  });
});

describe("watchPart: replays while subscribing", () => {
  test("a change already held when watched is not reported, and no entry is made", () => {
    const actor = machine();
    actor.send(approved.create());
    const rec = recorder();
    watchPart(actor, { root: actor, part: root, hooks: rec.hooks, context: () => ({}) });
    expect({ entries: rec.entries, changes: rec.changes() }).toEqual({ entries: [], changes: 0 });
  });

  test("an error already held is not reported without replayedErrors", () => {
    const actor = machine();
    actor.send(broken.create());
    const rec = recorder();
    watchPart(actor, { root: actor, part: root, hooks: rec.hooks, context: () => ({}) });
    expect({ entries: rec.entries, changes: rec.changes() }).toEqual({ entries: [], changes: 0 });
  });

  test("with replayedErrors, an error already held is reported once, inside the call, as an error entry", () => {
    const actor = machine();
    actor.send(broken.create());
    const rec = recorder();
    watchPart(actor, {
      root: actor,
      part: root,
      hooks: rec.hooks,
      context: () => ({}),
      replayedErrors: true,
    });
    expect({ entries: rec.entries, changes: rec.changes() }).toEqual({
      entries: [
        {
          from: "open",
          event: "broken",
          to: "__error",
          outcome: "stay",
          effects: [],
          context: {},
          error: brokenText(),
          sent: [],
        },
      ],
      changes: 0,
    });
  });
});

describe("watchPart: stop", () => {
  test("the returned function removes all three listeners, so nothing is reported after it", () => {
    const actor = machine();
    const rec = recorder();
    const stop = watchPart(actor, {
      root: actor,
      part: root,
      hooks: rec.hooks,
      context: () => ({}),
    });
    stop();
    actor.send(approved.create());
    expect({ entries: rec.entries, changes: rec.changes() }).toEqual({ entries: [], changes: 0 });
  });

  test("called again, stop does nothing and reports nothing", () => {
    const actor = machine();
    const rec = recorder();
    const stop = watchPart(actor, {
      root: actor,
      part: root,
      hooks: rec.hooks,
      context: () => ({}),
    });
    stop();
    stop();
    actor.send(broken.create());
    expect({ entries: rec.entries, changes: rec.changes() }).toEqual({ entries: [], changes: 0 });
  });

  test("stop called from an entry hook removes the change listener before core calls it for the same event", () => {
    const actor = machine();
    const rec = recorder(() => stop());
    const stop = watchPart(actor, {
      root: actor,
      part: root,
      hooks: rec.hooks,
      context: () => ({}),
    });
    actor.send(approved.create());
    expect({ entries: rec.entries.map((entry) => entry.outcome), changes: rec.changes() }).toEqual({
      entries: ["transition"],
      changes: 0,
    });
  });
});
