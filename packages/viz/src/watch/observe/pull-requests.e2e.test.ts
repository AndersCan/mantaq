import { VirtualClock } from "@mantaq/core";
import type { VizActorState, VizChild, VizLiveStep } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { approve, merge, prClosed, prOpened, pullRequests } from "../fixtures/pull-requests.ts";
import { observe } from "./observe.ts";

function heardFrom(made: ReturnType<typeof pullRequests>) {
  const heard: unknown[] = [];
  const observed = observe(made, {
    hooks: {
      stepTaken: (entry) => heard.push({ entry }),
      joined: (_actor, part) => heard.push({ joined: part }),
      left: (child) => heard.push({ left: child }),
      outputSent: (type) => heard.push({ sent: type }),
      changed: () => heard.push("changed"),
    },
  });
  return { heard, observed };
}

function prRef(key: string): { map: string; key: string } {
  return { map: "prs", key };
}

/** What the tracker's own step looks like: it stays in `watching`, with this many pull requests open. */
interface RootStep {
  event: string;
  open: number;
}

function rootEntry(step: RootStep): VizLiveStep {
  const { event, open } = step;
  return {
    from: "watching",
    event,
    to: "watching",
    outcome: "stay",
    effects: [],
    context: { open },
    error: null,
    sent: [],
  };
}

/** A pull request's move, with two open in the tracker. */
interface ChildStep {
  key: string;
  event: string;
  from: string;
  to: string;
}

function childEntry(step: ChildStep): VizLiveStep {
  const { key, event, from, to } = step;
  return {
    from: `prs.${from}`,
    event,
    to: `prs.${to}`,
    outcome: "transition",
    actor: prRef(key),
    effects: [],
    context: { open: 2 },
    error: null,
    sent: [],
  };
}

/** A pull request in the map, and the state it is in. */
interface InMap {
  key: string;
  state: string;
}

function inMap(at: InMap): VizChild {
  return { ...prRef(at.key), state: `prs.${at.state}` };
}

/** Where the tracker is: its children and how many pull requests are open. */
interface Tracker {
  children: VizChild[];
  open: number;
}

function tracker(at: Tracker): VizActorState {
  const { children, open } = at;
  return { state: "watching", regions: {}, children, context: { open }, payload: null };
}

describe("observing a pull request tracker", () => {
  test("hears each part in core's order, drops a child after its last entry, and where() tells where it is", () => {
    const made = pullRequests(VirtualClock());
    const { heard, observed } = heardFrom(made);
    made.actor.send(prOpened.create({ id: "a" }));
    made.actor.send(prOpened.create({ id: "b" }));
    const both = observed.where();
    made.prs.send("a", approve.create());
    made.prs.send("a", merge.create());
    made.actor.send(prClosed.create({ id: "b" }));
    expect({ heard, both, now: observed.where() }).toEqual({
      heard: [
        { joined: { kind: "root" } },
        { joined: { kind: "child", ref: prRef("a") } },
        { entry: rootEntry({ event: "prOpened", open: 1 }) },
        { sent: "counted" },
        "changed",
        { joined: { kind: "child", ref: prRef("b") } },
        { entry: rootEntry({ event: "prOpened", open: 2 }) },
        { sent: "counted" },
        "changed",
        { entry: childEntry({ key: "a", event: "approve", from: "open", to: "ready" }) },
        "changed",
        { left: inMap({ key: "a", state: "merged" }) },
        { entry: childEntry({ key: "a", event: "merge", from: "ready", to: "merged" }) },
        { left: inMap({ key: "b", state: "open" }) },
        { entry: rootEntry({ event: "prClosed", open: 1 }) },
        { sent: "counted" },
        "changed",
      ],
      both: tracker({
        children: [inMap({ key: "a", state: "open" }), inMap({ key: "b", state: "open" })],
        open: 2,
      }),
      now: tracker({ children: [], open: 1 }),
    });
  });

  test("hears nothing after stop, and the machine runs on", () => {
    const made = pullRequests(VirtualClock());
    const { heard, observed } = heardFrom(made);
    observed.stop();
    made.actor.send(prOpened.create({ id: "c" }));
    expect({ heard, keys: made.prs.keys() }).toEqual({
      heard: [{ joined: { kind: "root" } }],
      keys: ["c"],
    });
  });
});
