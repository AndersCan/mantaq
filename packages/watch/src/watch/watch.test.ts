import { VirtualClock } from "@mantaq/core";
import type { VizDocument, VizMachine, VizWatchMessage } from "@mantaq/viz";
import { VIZ_SCHEMA_VERSION } from "@mantaq/viz";
import { describe, expect, test } from "vite-plus/test";
import { manualDefer } from "../fakes.ts";
import { prOpened, pullRequests } from "../fixtures/pull-requests.ts";
import type { Made } from "../observe/observe.ts";
import { sseText, type Watch, watch, type WatchOptions } from "./watch.ts";

const NONE = JSON.parse("null");

function machineOf(id: string): VizMachine {
  return {
    id,
    initial: "watching",
    regions: [],
    maps: [],
    actors: [],
    states: [],
    events: [],
    outputs: ["counted"],
    partOutputs: {},
    context: [],
    partContext: {},
    edges: [],
    fuzz: NONE,
    runs: [{ name: "one", steps: [] }],
  };
}

function docOf(...machines: VizMachine[]): VizDocument {
  return { schemaVersion: VIZ_SCHEMA_VERSION, machines };
}

function made(): Made {
  return { actor: pullRequests(VirtualClock()).actor };
}

function watchRight<M extends Record<string, Made>>(options: WatchOptions<M>): Watch {
  const [issues, right] = watch(options);
  if (right === undefined) throw new Error(`expected Right, got ${JSON.stringify(issues)}`);
  return right;
}

describe("watch issues", () => {
  test("a key naming no machine in the document is the only issue, with its path", () => {
    const [issues] = watch({ viz: docOf(machineOf("tracker")), machines: { other: made() } });
    expect(issues).toStrictEqual([
      { path: "$.machines.other", message: "no machine other in the document" },
    ]);
  });

  test("a machine that is not an actor gives the expected-actor issue", () => {
    const [issues] = watch({
      viz: docOf(machineOf("tracker")),
      machines: { tracker: { actor: JSON.parse("{}") } },
    });
    expect(issues).toStrictEqual([
      { path: "$.machines.tracker.actor", message: "expected an actor" },
    ]);
  });

  test("a document id that is inherited, not own, names no machine", () => {
    const [issues] = watch({ viz: docOf(machineOf("tracker")), machines: { toString: made() } });
    expect(issues).toStrictEqual([
      { path: "$.machines.toString", message: "no machine toString in the document" },
    ]);
  });
});

describe("watch connections", () => {
  test("after dispose, the leave function from connect can be called directly", () => {
    const watched = watchRight({ viz: docOf(machineOf("tracker")), machines: { tracker: made() } });
    watched.dispose();
    const leave = watched.connect(() => {});
    expect(() => leave()).not.toThrow();
  });

  test("a connection that leaves gets its connect messages only", () => {
    const sent: VizWatchMessage[] = [];
    const watched = watchRight({ viz: docOf(machineOf("tracker")), machines: { tracker: made() } });
    const leave = watched.connect((message) => sent.push(message));
    leave();
    watched.dispose();
    expect(sent.map((message) => message.kind)).toStrictEqual(["open", "step"]);
  });

  test("the open message and step messages arrive frozen, nested values included", () => {
    const sent: VizWatchMessage[] = [];
    const watched = watchRight({ viz: docOf(machineOf("tracker")), machines: { tracker: made() } });
    watched.connect((message) => sent.push(message));
    const [open] = sent;
    expect(open?.kind).toBe("open");
    if (open?.kind !== "open") return;
    expect(Object.isFrozen(open.viz)).toBe(true);
    expect(Object.isFrozen(open.viz.machines[0])).toBe(true);
    expect(Object.isFrozen(open.viz.machines[0]?.outputs)).toBe(true);
  });

  test("the open message copy holds no runs and no fuzz and does not change the given document", () => {
    const viz = docOf(machineOf("tracker"));
    const watched = watchRight({ viz, machines: { tracker: made() } });
    const sent: VizWatchMessage[] = [];
    watched.connect((message) => sent.push(message));
    expect(sent[0]).toStrictEqual({
      kind: "open",
      viz: {
        schemaVersion: VIZ_SCHEMA_VERSION,
        machines: [{ ...machineOf("tracker"), runs: [], fuzz: NONE }],
      },
    });
    expect(viz.machines[0]?.runs).toHaveLength(1);
    expect(Object.isFrozen(viz.machines[0]?.outputs)).toBe(false);
  });

  test("a turn after a connect and dispose sends nothing to the old connection", () => {
    const { actor } = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watchRight({
      viz: docOf(machineOf("tracker")),
      machines: { tracker: { actor } },
      defer: later.defer,
    });
    const sent: VizWatchMessage[] = [];
    watched.connect((message) => sent.push(message));
    const before = sent.length;
    watched.dispose();
    actor.send(prOpened.create({ id: "1" }));
    later.flush();
    expect(sent.length).toBe(before);
  });
});

describe("sseText", () => {
  test("a message with a line break inside a string is one data line", () => {
    const text = sseText({
      kind: "step",
      machine: "a\nb",
      last: NONE,
      after: [],
      state: {
        state: "x",
        regions: {},
        children: [],
        context: NONE,
        payload: NONE,
      },
    });
    expect(text.split("\n")).toStrictEqual([expect.stringMatching(/^data: \{.*\}$/), "", ""]);
  });
});
