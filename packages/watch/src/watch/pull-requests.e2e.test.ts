import { VirtualClock } from "@mantaq/core";
import { Either } from "@mantaq/utils";
import { VIZ_SCHEMA_VERSION } from "@mantaq/viz";
import type {
  VizActorState,
  VizChild,
  VizDocument,
  VizLiveStep,
  VizState,
  VizWatchMessage,
} from "@mantaq/viz";
import { describe, expect, test } from "vite-plus/test";
import { manualDefer } from "../fakes.ts";
import { approve, merge, prOpened, pullRequests } from "../fixtures/pull-requests.ts";
import { vizJson } from "./share.ts";
import { sseText, watch } from "./watch.ts";

/** One state of the tracker's diagram: the tracker's own, or one of a pull request in the `prs` map. */
interface DiagramState {
  id: string;
  region?: string;
  initial?: boolean;
  final?: boolean;
}

function diagramState(state: DiagramState): VizState {
  const { id, region, initial = false, final = false } = state;
  const label = id.slice(id.lastIndexOf(".") + 1);
  return {
    id,
    label,
    region: region ?? null,
    initial,
    final,
    effects: [],
    coverage: null,
    tested: null,
    doc: null,
  };
}

/** The document the page would draw for the tracker, as a build of it gives it. */
function trackerDocument(): VizDocument {
  return {
    schemaVersion: VIZ_SCHEMA_VERSION,
    machines: [
      {
        id: "tracker",
        initial: "watching",
        regions: ["prs"],
        maps: ["prs"],
        actors: [],
        states: [
          diagramState({ id: "watching", initial: true }),
          diagramState({ id: "prs.open", region: "prs", initial: true }),
          diagramState({ id: "prs.ready", region: "prs" }),
          diagramState({ id: "prs.merged", region: "prs", final: true }),
        ],
        events: [],
        outputs: ["counted"],
        partOutputs: {},
        context: null,
        partContext: {},
        edges: [],
        fuzz: null,
        runs: [
          {
            name: "one pull request",
            steps: [{ kind: "event", event: "prOpened", payload: { id: "a" } }],
          },
        ],
      },
    ],
  };
}

/** The document as the open message carries it: no runs, no fuzz results. */
function sentDocument(viz: VizDocument): VizDocument {
  const machines = viz.machines.map((machine) => ({ ...machine, runs: [], fuzz: null }));
  return { ...viz, machines };
}

/** Where the tracker is: the pull requests in its map, each in its state, and how many it counts open. */
interface TrackerAt {
  prs: Record<string, string>;
  open: number;
}

function trackerState(at: TrackerAt): VizActorState {
  const children: VizChild[] = Object.entries(at.prs).map(([key, state]) => ({
    map: "prs",
    key,
    state: `prs.${state}`,
  }));
  return { state: "watching", regions: {}, children, context: { open: at.open }, payload: null };
}

/** A step message of the tracker. */
interface StepAt {
  last: Extract<VizWatchMessage, { kind: "step" }>["last"];
  after: VizLiveStep[];
  state: VizActorState;
}

function step(at: StepAt): VizWatchMessage {
  return { kind: "step", machine: "tracker", ...at };
}

/** A pull request's move, while the tracker counts one open. */
interface PrMove {
  event: string;
  from: string;
  to: string;
}

function prEntry(move: PrMove): VizLiveStep {
  return {
    from: `prs.${move.from}`,
    event: move.event,
    to: `prs.${move.to}`,
    outcome: "transition",
    actor: { map: "prs", key: "a" },
    effects: [],
    context: { open: 1 },
    error: null,
    sent: [],
  };
}

function opened(open: number): VizLiveStep {
  return {
    from: "watching",
    event: "prOpened",
    to: "watching",
    outcome: "stay",
    effects: [],
    context: { open },
    error: null,
    sent: ["counted"],
  };
}

describe("watching a pull request tracker", () => {
  test("each connection gets the document, where the tracker is, then one step per turn", () => {
    const viz = trackerDocument();
    const made = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watch({
      viz,
      machines: { tracker: made },
      share: (shared) => vizJson(shared),
      defer: later.defer,
    });
    if (Either.isLeft(watched)) throw new Error("the tracker is in its document");
    const first: VizWatchMessage[] = [];
    const stopFirst = watched[1].connect((message) => first.push(message));
    const text = sseText(first[1] ?? { kind: "open", viz });

    made.actor.send(prOpened.create({ id: "a" }));
    later.flush();
    made.prs.send("a", approve.create());
    made.prs.send("a", merge.create());
    later.flush();
    made.prs.spawn("c");
    later.flush();

    const second: VizWatchMessage[] = [];
    watched[1].connect((message) => second.push(message));
    watched[1].connect(() => {
      throw new Error("this connection is gone");
    });
    stopFirst();
    made.actor.send(prOpened.create({ id: "d" }));
    later.flush();
    watched[1].dispose();
    made.actor.send(prOpened.create({ id: "e" }));
    later.flush();

    const open = { kind: "open", viz: sentDocument(viz) };
    expect({ first, second, text, pending: later.pending(), viz }).toEqual({
      first: [
        open,
        step({ last: null, after: [], state: trackerState({ prs: {}, open: 0 }) }),
        step({ last: opened(1), after: [], state: trackerState({ prs: { a: "open" }, open: 1 }) }),
        step({
          last: prEntry({ event: "approve", from: "open", to: "ready" }),
          after: [prEntry({ event: "merge", from: "ready", to: "merged" })],
          state: trackerState({ prs: {}, open: 1 }),
        }),
        step({ last: null, after: [], state: trackerState({ prs: { c: "open" }, open: 1 }) }),
      ],
      second: [
        open,
        step({ last: null, after: [], state: trackerState({ prs: { c: "open" }, open: 1 }) }),
        step({
          last: opened(2),
          after: [],
          state: trackerState({ prs: { c: "open", d: "open" }, open: 2 }),
        }),
      ],
      text: 'data: {"kind":"step","machine":"tracker","last":null,"after":[],"state":{"state":"watching","regions":{},"children":[],"context":{"open":0},"payload":null}}\n\n',
      pending: 0,
      viz: trackerDocument(),
    });
  });

  test("a machine the document does not have is refused, and nothing is watched", () => {
    const made = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watch({
      viz: trackerDocument(),
      machines: { tracker: made, reviews: pullRequests(VirtualClock()) },
      defer: later.defer,
    });
    made.actor.send(prOpened.create({ id: "a" }));
    expect({ watched, pending: later.pending() }).toEqual({
      watched: Either.left([
        { path: "$.machines.reviews", message: "no machine reviews in the document" },
      ]),
      pending: 0,
    });
  });
});
