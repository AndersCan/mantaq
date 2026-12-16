import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";
import type { VizChild, VizLiveStep } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import type { MapListener } from "../parts/maps.ts";
import type { ObservedPart } from "./part.ts";
import { observe, type ObserveHooks } from "./observe.ts";

const approved = event("approved")();
const open = state("open")();
const ready = state("ready")();

function machine(clock: VirtualClock) {
  return Actor({
    clock,
    inputs: [approved],
    states: [open, ready],
    initial: open,
    setup: (m) => {
      m.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
    },
  });
}

function finishing(clock: VirtualClock) {
  const finished = state("finished")().final();
  return Actor({
    clock,
    inputs: [approved],
    states: [open, finished],
    initial: open,
    setup: (m) => {
      m.state(open).on(approved, { to: [finished], handler: () => ({ state: finished }) });
    },
  });
}

const reopened = event("reopened")();

/** Open <-> ready, so a child can step again after it left. */
function toggling(clock: VirtualClock) {
  return Actor({
    clock,
    inputs: [approved, reopened],
    states: [open, ready],
    initial: open,
    setup: (m) => {
      m.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
      m.state(ready).on(reopened, { to: [open], handler: () => ({ state: open }) });
    },
  });
}

/** A map holding one child "a" whose `kill` reports `remove` but leaves the actor running. */
function looseMap(child: ReturnType<typeof toggling>) {
  let present = true;
  const removes: MapListener[] = [];
  return {
    keys: () => (present ? ["a"] : []),
    get: (key: string) => (present && key === "a" ? child : undefined),
    spawn: () => {},
    ensure: () => {},
    kill: () => {
      present = false;
      for (const listener of removes) listener.fn("a");
    },
    snapshot: () => {},
    dispose: () => {},
    on: (name: "spawn" | "remove", listener: MapListener) => {
      if (name === "remove") removes.push(listener);
      return () => {};
    },
  };
}

function context() {
  return { n: 1 };
}

interface RecorderOptions {
  throwOnJoin?: boolean;
  onLeft?: (child: VizChild) => void;
}

function recorder(options: RecorderOptions = {}) {
  const entries: VizLiveStep[] = [];
  const joined: ObservedPart[] = [];
  const left: VizChild[] = [];
  const log: string[] = [];
  const hooks: ObserveHooks = {
    stepTaken: (entry) => {
      entries.push(entry);
      log.push(`entry:${entry.to}`);
    },
    joined: (_actor, part) => {
      joined.push(part);
      if (options.throwOnJoin === true) throw new Error("joined refused");
    },
    left: (child) => {
      left.push(child);
      log.push("left");
      options.onLeft?.(child);
    },
    outputSent: () => {},
    changed: () => {},
  };
  return { hooks, entries, joined, left, log };
}

describe("observe", () => {
  test("exposes the maps and the other actors by name", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    const made = { actor: machine(clock), helper: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    expect({ maps: Object.keys(seen.maps), actors: Object.keys(seen.actors) }).toEqual({
      maps: ["jobs"],
      actors: ["helper"],
    });
    seen.stop();
  });

  test("a throwing joined at the call is caught: observe returns and the root still reports", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    jobs.spawn("a");
    const made = { actor: machine(clock), helper: machine(clock), jobs };
    const rec = recorder({ throwOnJoin: true });
    const seen = observe(made, { hooks: rec.hooks, context });
    made.actor.send(approved.create());
    expect({
      joinedCount: rec.joined.length,
      entryTo: rec.entries.map((entry) => entry.to),
    }).toEqual({
      joinedCount: 3,
      entryTo: ["ready"],
    });
    seen.stop();
  });

  test("a throwing joined for a child spawned later is caught and the child is still watched", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    const made = { actor: machine(clock), jobs };
    const rec = recorder({ throwOnJoin: true });
    const seen = observe(made, { hooks: rec.hooks, context });
    jobs.spawn("c");
    jobs.send("c", approved.create());
    expect(rec.entries.map((entry) => entry.actor)).toEqual([{ map: "jobs", key: "c" }]);
    seen.stop();
  });

  test("a leaving child gets left before its listeners are removed", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    jobs.spawn("a");
    const held = jobs.get("a");
    const made = { actor: machine(clock), jobs };
    const rec = recorder({
      onLeft: () => {
        held?.send(approved.create());
      },
    });
    const seen = observe(made, { hooks: rec.hooks, context });
    jobs.kill("a");
    const logBeforeSecond = rec.log.length;
    held?.send(approved.create());
    expect({
      log: rec.log.slice(0, logBeforeSecond),
      extraAfterRemoval: rec.log.length - logBeforeSecond,
    }).toEqual({
      log: ["left", "entry:jobs.ready"],
      extraAfterRemoval: 0,
    });
    seen.stop();
  });

  test("an auto-reaped child leaves inside its final transition, and its entry is still reported", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => finishing(clock), { autoReap: true });
    jobs.spawn("a");
    const made = { actor: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    jobs.send("a", approved.create());
    expect({
      log: rec.log,
      entries: rec.entries.map((entry) => entry.to),
    }).toEqual({
      log: ["left", "entry:jobs.finished"],
      entries: ["jobs.finished"],
    });
    seen.stop();
  });

  test("a child that left in the state it last reported is not heard from again", () => {
    const clock = VirtualClock();
    const child = toggling(clock);
    const jobs = looseMap(child);
    const made = { actor: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    child.send(approved.create());
    jobs.kill();
    child.send(reopened.create());
    expect(rec.entries.map((entry) => entry.to)).toEqual(["jobs.ready"]);
    seen.stop();
  });

  test("a child leaving does not stop another key of the same map", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    jobs.spawn("a");
    jobs.spawn("b");
    const made = { actor: machine(clock), jobs };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    jobs.kill("a");
    jobs.send("b", approved.create());
    expect(rec.entries.map((entry) => entry.actor)).toEqual([{ map: "jobs", key: "b" }]);
    seen.stop();
  });

  test("a child leaving does not stop the same key of another map", () => {
    const clock = VirtualClock();
    const jobs = createActorMap(() => machine(clock));
    const tasks = createActorMap(() => machine(clock));
    jobs.spawn("a");
    tasks.spawn("a");
    const made = { actor: machine(clock), jobs, tasks };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    jobs.kill("a");
    tasks.send("a", approved.create());
    expect(rec.entries.map((entry) => entry.actor)).toEqual([{ map: "tasks", key: "a" }]);
    seen.stop();
  });

  test("without a context option, an entry holds the root's context as JSON", () => {
    const root = Actor({
      clock: VirtualClock(),
      inputs: [approved],
      states: [open, ready],
      initial: open,
      context: { reviews: 2 },
      setup: (m) => {
        m.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
      },
    });
    const rec = recorder();
    const seen = observe({ actor: root }, { hooks: rec.hooks });
    root.send(approved.create());
    expect(rec.entries.map((entry) => entry.context)).toEqual([{ reviews: 2 }]);
    seen.stop();
  });

  test("without a context option, a context JSON cannot write gives null", () => {
    const root = Actor({
      clock: VirtualClock(),
      inputs: [approved],
      states: [open, ready],
      initial: open,
      context: { big: 1n },
      setup: (m) => {
        m.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
      },
    });
    const rec = recorder();
    const seen = observe({ actor: root }, { hooks: rec.hooks });
    root.send(approved.create());
    expect(rec.entries.map((entry) => entry.context)).toEqual([JSON.parse("null")]);
    seen.stop();
  });

  test("after stop, the root's transitions are not reported and stop is idempotent", () => {
    const clock = VirtualClock();
    const made = { actor: machine(clock) };
    const rec = recorder();
    const seen = observe(made, { hooks: rec.hooks, context });
    seen.stop();
    seen.stop();
    made.actor.send(approved.create());
    expect(rec.entries).toEqual([]);
  });
});
