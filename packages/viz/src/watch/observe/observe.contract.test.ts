import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";
import type { VizLiveStep } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import type { ObservedPart } from "./part.ts";
import { observe, type ObserveHooks } from "./observe.ts";

const approved = event("approved")();
const boom = event("boom")();
const open = state("open")();
const ready = state("ready")();

function machine(clock: VirtualClock) {
  return Actor({
    clock,
    inputs: [approved, boom],
    states: [open, ready],
    initial: open,
    setup: (m) => {
      m.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
      m.state(open).on(boom, { to: [ready], handler: () => JSON.parse("{") });
    },
  });
}

function recorder() {
  const entries: VizLiveStep[] = [];
  const joined: ObservedPart[] = [];
  const left: unknown[] = [];
  const sent: string[] = [];
  const changes: number[] = [];
  const hooks: ObserveHooks = {
    stepTaken: (entry) => {
      entries.push(entry);
    },
    joined: (_actor, part) => {
      joined.push(part);
    },
    left: (child) => {
      left.push(child);
    },
    outputSent: (type) => {
      sent.push(type);
    },
    changed: () => {
      changes.push(1);
    },
  };
  return { hooks, entries, joined, left, sent, changes };
}

function context() {
  return { n: 1 };
}

const noError: VizLiveStep["error"] = JSON.parse("null");

describe("observe", () => {
  test("joined runs for the root first, then each map child; children are found at the call", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    jobs.spawn("a");
    jobs.spawn("b");
    const made = { actor: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    const rest = rec.joined.slice(1);
    const restJson = rest.map((part) => JSON.stringify(part));
    restJson.sort();
    expect({
      first: rec.joined[0],
      children: restJson,
    }).toEqual({
      first: { kind: "root" },
      children: [
        JSON.stringify({ kind: "child", ref: { map: "jobs", key: "a" } }),
        JSON.stringify({ kind: "child", ref: { map: "jobs", key: "b" } }),
      ],
    });
    seen.stop();
  });

  test("another actor beside the machine joins as kind actor, after the root and before map children", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    jobs.spawn("a");
    const made = { actor: machine(clock), helper: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    expect(rec.joined).toEqual([
      { kind: "root" },
      { kind: "actor", ref: { region: "helper" } },
      { kind: "child", ref: { map: "jobs", key: "a" } },
    ]);
    seen.stop();
  });

  test("a transition of the root is one entry with the root's context and no actor key", () => {
    const clock = VirtualClock();
    const made = { actor: machine(clock) };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    made.actor.send(approved.create());
    expect(rec.entries).toStrictEqual([
      {
        from: "open",
        event: "approved",
        to: "ready",
        outcome: "transition",
        effects: [],
        context: { n: 1 },
        error: noError,
        sent: [],
      },
    ]);
    seen.stop();
  });

  test("an error of the root is one entry with outcome stay from the state it threw in, to core's __error", () => {
    const clock = VirtualClock();
    const made = { actor: machine(clock) };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    made.actor.send(boom.create());
    expect(rec.entries).toStrictEqual([
      {
        from: "open",
        event: "boom",
        to: "__error",
        outcome: "stay",
        effects: [],
        context: { n: 1 },
        error: expect.any(String),
        sent: [],
      },
    ]);
    seen.stop();
  });

  test("an error the root already holds at the call is not reported unless replayErrors", () => {
    const clock = VirtualClock();
    const made = { actor: machine(clock) };
    made.actor.send(boom.create());
    const quiet = recorder();
    const quietSeen = observe(made, { hooks: quiet.hooks, context });
    const loud = recorder();
    const loudSeen = observe(made, { hooks: loud.hooks, context, replayErrors: true });
    expect({ quiet: quiet.entries.length, loud: loud.entries.length }).toEqual({
      quiet: 0,
      loud: 1,
    });
    quietSeen.stop();
    loudSeen.stop();
  });

  test("the call reports no change; a later change of a part calls changed", () => {
    const clock = VirtualClock();
    const made = { actor: machine(clock) };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    const atCall = rec.changes.length;
    made.actor.send(approved.create());
    expect({ atCall, after: rec.changes.length }).toEqual({ atCall: 0, after: 1 });
    seen.stop();
  });

  test("a transition of a map child is an entry with the child's ref and the map name as state prefix", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    jobs.spawn("a");
    const made = { actor: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    jobs.send("a", approved.create());
    expect(rec.entries).toStrictEqual([
      {
        from: "jobs.open",
        event: "approved",
        to: "jobs.ready",
        outcome: "transition",
        actor: { map: "jobs", key: "a" },
        effects: [],
        context: { n: 1 },
        error: noError,
        sent: [],
      },
    ]);
    seen.stop();
  });

  test("a child spawned after the call joins after it is watched, and a killed child leaves", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    const made = { actor: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    jobs.spawn("c");
    const joinedLast = rec.joined[rec.joined.length - 1];
    jobs.kill("c");
    expect({ joinedLast, leftCount: rec.left.length }).toEqual({
      joinedLast: { kind: "child", ref: { map: "jobs", key: "c" } },
      leftCount: 1,
    });
    seen.stop();
  });

  test("after stop no hook runs, and a second stop does nothing", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    const made = { actor: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    const before = {
      joined: rec.joined.length,
      entries: rec.entries.length,
      changes: rec.changes.length,
    };
    seen.stop();
    seen.stop();
    made.actor.send(approved.create());
    jobs.spawn("z");
    expect({
      before,
      after: {
        joined: rec.joined.length,
        entries: rec.entries.length,
        changes: rec.changes.length,
      },
    }).toEqual({
      before,
      after: before,
    });
  });
});
