// @vitest-environment happy-dom
import type { AnyActor, Clock } from "@mantaq/core";
import { Actor, event, state, VirtualClock } from "@mantaq/core";
import type { ActorMap } from "@mantaq/sugar";
import { createActorMap } from "@mantaq/sugar";
import type { VizJson, VizLiveStep } from "@mantaq/viz";
import type { ObservedPart } from "@mantaq/watch";
import { expect, test } from "vite-plus/test";
import { type SessionOptions, watchSession } from "./session.ts";

const prOpened = event("prOpened")<{ id: string }>();
const prClosed = event("prClosed")<{ id: string }>();
const counted = event("counted")();
const watching = state("watching")();
const open = state("open")();
const idle = state("idle")();

/** A child of the tracker's map, or another actor beside it: it takes no events. */
function child(clock: Clock) {
  return Actor({ clock, inputs: [], states: [open], initial: open, setup: () => {} });
}

/** A tracker: each pull request opened spawns a child under its id in `prs`. */
function tracker(clock: Clock, regions: Record<string, AnyActor> = {}) {
  const prs = createActorMap(() => child(clock));
  const actor = Actor({
    clock,
    inputs: [prOpened, prClosed],
    outputs: [counted],
    states: [watching],
    initial: watching,
    context: { open: 0 },
    regions,
    setup: (machine) => {
      machine
        .state(watching)
        .on(prOpened, {
          handler: (opened, { context }) => {
            prs.spawn(opened.payload.id);
            context.set({ open: context.get().open + 1 });
            return { emit: [counted.create()] };
          },
        })
        .on(prClosed, {
          handler: (closed, { context }) => {
            prs.kill(closed.payload.id);
            context.set({ open: context.get().open - 1 });
            return { emit: [counted.create()] };
          },
        });
    },
  });
  return { actor, prs };
}

/** A map as sugar shipped it before map events: its methods call the map at call time, without `on`. */
function withoutEvents(map: ActorMap): Omit<ActorMap, "on"> {
  return {
    keys: () => map.keys(),
    get: (key) => map.get(key),
    has: (key) => map.has(key),
    spawn: (key) => map.spawn(key),
    ensure: (key) => map.ensure(key),
    kill: (key) => map.kill(key),
    snapshot: (key) => map.snapshot(key),
    send: (key, ...events) => map.send(key, ...events),
    dispose: () => map.dispose(),
    get size(): number {
      return map.size;
    },
  };
}

interface ListenOptions {
  root: AnyActor<unknown>;
  log?: VizLiveStep[];
}

/** The driver's side of the options: what it hears, and a step count it sets by hand. */
function listen(options: ListenOptions) {
  const entries: VizLiveStep[] = [];
  const parts: ObservedPart[] = [];
  const tally = { changes: 0, steps: 0 };
  const hooks: SessionOptions = {
    root: options.root,
    log: options.log ?? [],
    record: (entry) => {
      entries.push(entry);
    },
    joined: (_actor, part) => {
      parts.push(part);
    },
    changed: () => {
      tally.changes += 1;
    },
    count: () => tally.steps,
  };
  return { options: hooks, entries, parts, tally };
}

/** What JSON null is, without a null literal. */
const nothing: VizJson = JSON.parse("null");
const noError: VizLiveStep["error"] = JSON.parse("null");
/** The entry the first prOpened step makes on the tracker: it stays in `watching`, context read after its handler. */
/** The entry a prOpened step makes on the tracker: it stays in `watching`. */
const openedStep: VizLiveStep = {
  from: "watching",
  event: "prOpened",
  to: "watching",
  outcome: "stay",
  effects: [],
  sent: [],
  context: { open: 1 },
  error: noError,
};

test("maps: a made object's actor maps are named by their key", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  expect({ maps: Object.keys(session.maps), actors: Object.keys(session.actors) }).toStrictEqual({
    maps: ["prs"],
    actors: [],
  });
});

test("actors: a made object's other actors are named by their key", () => {
  const clock = VirtualClock();
  const { actor, prs } = tracker(clock);
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs, aux: child(clock) }, options);
  expect({ maps: Object.keys(session.maps), actors: Object.keys(session.actors) }).toStrictEqual({
    maps: ["prs"],
    actors: ["aux"],
  });
});

test("maps and actors: a made value that is undefined observes the root alone", () => {
  const { actor } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession(undefined, options);
  expect({ maps: Object.keys(session.maps), actors: Object.keys(session.actors) }).toStrictEqual({
    maps: [],
    actors: [],
  });
});

test("maps and actors: a made value that is not an object observes the root alone", () => {
  const { actor } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession("made", options);
  expect({ maps: Object.keys(session.maps), actors: Object.keys(session.actors) }).toStrictEqual({
    maps: [],
    actors: [],
  });
});

test("view: gives state, regions, children, removed, context and payload where the machine is now", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  expect(session.view()).toStrictEqual({
    state: "watching",
    regions: {},
    children: [{ map: "prs", key: "a", state: "prs.open", since: 0 }],
    removed: [],
    context: { open: 1 },
    payload: nothing,
  });
});

test("view: keys come in the order state, regions, children, removed, context, payload", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  expect(Object.keys(session.view())).toStrictEqual([
    "state",
    "regions",
    "children",
    "removed",
    "context",
    "payload",
  ]);
});

test("children: a child that joins gets since = count() as it joins", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options, tally } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  tally.steps = 3;
  actor.send(prOpened.create({ id: "a" }));
  expect(session.view().children).toStrictEqual([
    { map: "prs", key: "a", state: "prs.open", since: 3 },
  ]);
});

test("children: view() calls where() first, so a child spawned since the call is listed", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  prs.spawn("b");
  expect(session.view().children).toStrictEqual([
    { map: "prs", key: "b", state: "prs.open", since: 0 },
  ]);
});

test("children: each child keys come in the order map, key, state, since", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  const [first] = session.view().children;
  expect(Object.keys(first ?? {})).toStrictEqual(["map", "key", "state", "since"]);
});

test("removed: a child that left gets map, key, state, since, and until = count() when it left", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options, tally } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  tally.steps = 4;
  actor.send(prClosed.create({ id: "a" }));
  expect(session.view().removed).toStrictEqual([
    { map: "prs", key: "a", state: "prs.open", since: 0, until: 4 },
  ]);
});

test("removed: each removed entry keys come in the order map, key, state, since, until", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  actor.send(prClosed.create({ id: "a" }));
  const [gone] = session.view().removed ?? [];
  expect(Object.keys(gone ?? {})).toStrictEqual(["map", "key", "state", "since", "until"]);
});

test("removed: children appear in the order they left", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  actor.send(prOpened.create({ id: "b" }));
  actor.send(prClosed.create({ id: "b" }));
  actor.send(prClosed.create({ id: "a" }));
  expect((session.view().removed ?? []).map((gone) => gone.key)).toStrictEqual(["b", "a"]);
});

test("removed: is a new array on each view()", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  actor.send(prClosed.create({ id: "a" }));
  const first = session.view().removed;
  const second = session.view().removed;
  expect(first).not.toBe(second);
  expect(first).toStrictEqual(second);
});

test("joined: the root alone is joined first, as the root part", () => {
  const { actor } = tracker(VirtualClock());
  const { options, parts } = listen({ root: actor });
  watchSession({ actor }, options);
  expect(parts).toStrictEqual([{ kind: "root" }]);
});

test("joined: the root, then other actors by name, then map children, each as its part", () => {
  const clock = VirtualClock();
  const { actor, prs } = tracker(clock);
  prs.spawn("a");
  const { options, parts } = listen({ root: actor });
  watchSession({ actor, prs, aux: child(clock) }, options);
  expect(parts).toStrictEqual([
    { kind: "root" },
    { kind: "actor", ref: { region: "aux" } },
    { kind: "child", ref: { map: "prs", key: "a" } },
  ]);
});

test("joined: a region is never joined", () => {
  const clock = VirtualClock();
  const region = Actor({ clock, inputs: [], states: [idle], initial: idle, setup: () => {} });
  const { actor } = tracker(clock, { r: region });
  const { options, parts } = listen({ root: actor });
  watchSession({ actor }, options);
  expect(parts).toStrictEqual([{ kind: "root" }]);
});

test("regions: view() gives each region path its current full state id", () => {
  const clock = VirtualClock();
  const region = Actor({ clock, inputs: [], states: [idle], initial: idle, setup: () => {} });
  const { actor } = tracker(clock, { r: region });
  const { options } = listen({ root: actor });
  const session = watchSession({ actor }, options);
  expect(session.view().regions).toStrictEqual({ r: "r.idle" });
});

test("patchOldMaps: a child spawned through a map without events is joined", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options, parts } = listen({ root: actor });
  const made = { actor, prs: withoutEvents(prs) };
  watchSession(made, options);
  made.prs.spawn("a");
  expect(parts).toStrictEqual([{ kind: "root" }, { kind: "child", ref: { map: "prs", key: "a" } }]);
});

test("record: each entry observe reports is recorded at once", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options, entries } = listen({ root: actor });
  watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  expect(entries).toStrictEqual([openedStep]);
});

test("changed: a sent output calls changed once, and observe's change calls nothing more", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options, tally } = listen({ root: actor });
  watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  expect(tally.changes).toStrictEqual(1);
});

test("sent: an output is pushed onto the last entry of log, even when a change is not filed", () => {
  const { actor, prs } = tracker(VirtualClock());
  const log: VizLiveStep[] = [{ ...openedStep, sent: [] }];
  const { options } = listen({ root: actor, log });
  watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  expect(log).toStrictEqual([{ ...openedStep, sent: ["counted"] }]);
});

test("sent: an output is filed on the log's last entry only", () => {
  const { actor, prs } = tracker(VirtualClock());
  const earlier: VizLiveStep = { ...openedStep, event: "earlier", sent: [] };
  const log: VizLiveStep[] = [earlier, { ...openedStep, sent: [] }];
  const { options } = listen({ root: actor, log });
  watchSession({ actor, prs }, options);
  actor.send(prOpened.create({ id: "a" }));
  expect(log).toStrictEqual([earlier, { ...openedStep, sent: ["counted"] }]);
});

test("view: a child that joins while view() runs calls no changed", () => {
  const { actor, prs } = tracker(VirtualClock());
  const { options, tally } = listen({ root: actor });
  const session = watchSession({ actor, prs }, options);
  prs.spawn("b");
  session.view();
  expect(tally.changes).toStrictEqual(0);
});
