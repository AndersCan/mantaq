import { Actor, event, state, VirtualClock } from "@mantaq/core";
import type { VizDocument, VizMachine, VizWatchMessage } from "@mantaq/viz";
import { VIZ_SCHEMA_VERSION } from "@mantaq/viz";
import { describe, expect, test } from "vite-plus/test";
import { manualDefer } from "../fakes.ts";
import { prOpened, pullRequests } from "../fixtures/pull-requests.ts";
import type { Made } from "../observe/observe.ts";
import type { Watch, WatchOptions } from "./watch.ts";
import { sseText, watch } from "./watch.ts";
import { ERROR_NOT_SHARED } from "./share.ts";

const RUNS: VizMachine["runs"] = [{ name: "one", steps: [] }];
const NONE = JSON.parse("null");

interface MachineOfOptions {
  runs: VizMachine["runs"];
}

function machineOf(id: string, options: MachineOfOptions): VizMachine {
  return {
    id,
    initial: "watching",
    regions: [],
    maps: ["prs"],
    actors: [],
    states: [],
    events: [],
    outputs: ["counted"],
    partOutputs: {},
    context: [],
    partContext: {},
    edges: [],
    fuzz: NONE,
    runs: options.runs,
  };
}

function docOf(...machines: VizMachine[]): VizDocument {
  return { schemaVersion: VIZ_SCHEMA_VERSION, machines };
}

function trackerDoc(): VizDocument {
  return docOf(machineOf("tracker", { runs: RUNS }));
}

function made(): Made {
  return { actor: pullRequests(VirtualClock()).actor };
}

function notAnActor(): Made {
  return { actor: JSON.parse("{}") };
}

/** The result's watch when it is Right; undefined otherwise. */
function watchRight<M extends Record<string, Made>>(options: WatchOptions<M>): Watch | undefined {
  const [, right] = watch(options);
  return right;
}

function steps(messages: VizWatchMessage[]) {
  return messages.flatMap((message) => (message.kind === "step" ? [message] : []));
}

function lastShape(messages: VizWatchMessage[]) {
  const last = steps(messages).slice(-1);
  return last.map((message) => [
    message.machine,
    message.last?.event,
    message.last?.sent,
    message.after,
  ]);
}

describe("watch", () => {
  test("a key with no machine in viz gives the no-machine issue, and nothing is watched", () => {
    expect(watch({ viz: trackerDoc(), machines: { ghost: made() } })).toStrictEqual([
      [{ path: "$.machines.ghost", message: "no machine ghost in the document" }],
      undefined,
    ]);
  });

  test("a key whose actor is not an actor gives the expected-actor issue", () => {
    expect(watch({ viz: trackerDoc(), machines: { tracker: notAnActor() } })).toStrictEqual([
      [{ path: "$.machines.tracker.actor", message: "expected an actor" }],
      undefined,
    ]);
  });

  test("a key with no machine gives only its no-machine issue, not the actor one", () => {
    expect(watch({ viz: trackerDoc(), machines: { ghost: notAnActor() } })).toStrictEqual([
      [{ path: "$.machines.ghost", message: "no machine ghost in the document" }],
      undefined,
    ]);
  });

  test("every key's issue comes in the machines' key order", () => {
    expect(watch({ viz: trackerDoc(), machines: { zed: made(), alpha: made() } })).toStrictEqual([
      [
        { path: "$.machines.zed", message: "no machine zed in the document" },
        { path: "$.machines.alpha", message: "no machine alpha in the document" },
      ],
      undefined,
    ]);
  });

  test("a Right's open message is the document with runs emptied and fuzz null, and the given document is unchanged", () => {
    const viz = trackerDoc();
    const sent: VizWatchMessage[] = [];
    const watched = watchRight({ viz, machines: { tracker: made() } });
    watched?.connect((message) => sent.push(message));
    expect(sent.slice(0, 1)).toStrictEqual([
      {
        kind: "open",
        viz: docOf(machineOf("tracker", { runs: [] })),
      },
    ]);
    expect(viz).toStrictEqual(trackerDoc());
  });

  test("the open message holds only the machines the keys name, in the document's order; an unnamed machine is left out", () => {
    const viz = docOf(
      machineOf("other", { runs: RUNS }),
      machineOf("extra", { runs: RUNS }),
      machineOf("tracker", { runs: RUNS }),
    );
    const sent: VizWatchMessage[] = [];
    const watched = watchRight({ viz, machines: { tracker: made(), other: made() } });
    watched?.connect((message) => sent.push(message));
    expect(sent.slice(0, 1)).toStrictEqual([
      {
        kind: "open",
        viz: docOf(machineOf("other", { runs: [] }), machineOf("tracker", { runs: [] })),
      },
    ]);
    expect(viz).toStrictEqual(
      docOf(
        machineOf("other", { runs: RUNS }),
        machineOf("extra", { runs: RUNS }),
        machineOf("tracker", { runs: RUNS }),
      ),
    );
  });

  test("connect sends the open message, then each machine's now() in key order", () => {
    const viz = docOf(machineOf("other", { runs: RUNS }), machineOf("tracker", { runs: RUNS }));
    const sent: VizWatchMessage[] = [];
    const watched = watchRight({ viz, machines: { tracker: made(), other: made() } });
    watched?.connect((message) => sent.push(message));
    expect(
      sent.map((message) => (message.kind === "step" ? message.machine : message.kind)),
    ).toStrictEqual(["open", "tracker", "other"]);
    expect(steps(sent)).toStrictEqual([
      {
        kind: "step",
        machine: "tracker",
        last: NONE,
        after: [],
        state: {
          state: expect.any(String),
          regions: {},
          children: [],
          context: NONE,
          payload: NONE,
        },
      },
      {
        kind: "step",
        machine: "other",
        last: NONE,
        after: [],
        state: {
          state: expect.any(String),
          regions: {},
          children: [],
          context: NONE,
          payload: NONE,
        },
      },
    ]);
  });

  test("a step after a transition goes to every connection, with the event name and sent output names", () => {
    const { actor } = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watchRight({
      viz: trackerDoc(),
      machines: { tracker: { actor } },
      defer: later.defer,
    });
    const first: VizWatchMessage[] = [];
    const second: VizWatchMessage[] = [];
    watched?.connect((message) => first.push(message));
    watched?.connect((message) => second.push(message));
    actor.send(prOpened.create({ id: "1" }));
    later.flush();
    expect(lastShape(first)).toStrictEqual([["tracker", "prOpened", ["counted"], []]]);
    expect(lastShape(second)).toStrictEqual([["tracker", "prOpened", ["counted"], []]]);
  });

  test("a message from a turn goes to every connection present when it is sent, also one made during the turn", () => {
    const { actor } = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watchRight({
      viz: trackerDoc(),
      machines: { tracker: { actor } },
      defer: later.defer,
    });
    const early: VizWatchMessage[] = [];
    const late: VizWatchMessage[] = [];
    watched?.connect((message) => early.push(message));
    actor.send(prOpened.create({ id: "1" }));
    watched?.connect((message) => late.push(message));
    later.flush();
    expect(steps(late).map((message) => message.last?.event)).toStrictEqual([
      undefined,
      "prOpened",
    ]);
    expect(steps(early).map((message) => message.last?.event)).toStrictEqual([
      undefined,
      "prOpened",
    ]);
  });

  test("a connection that leaves gets no more messages, and leaving twice does nothing", () => {
    const { actor } = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watchRight({
      viz: trackerDoc(),
      machines: { tracker: { actor } },
      defer: later.defer,
    });
    const sent: VizWatchMessage[] = [];
    const leave = watched?.connect((message) => sent.push(message));
    const before = sent.length;
    leave?.();
    leave?.();
    actor.send(prOpened.create({ id: "1" }));
    later.flush();
    expect(sent.length).toBe(before);
  });

  test("a send that throws drops that connection only; the others still get the messages", () => {
    const { actor } = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watchRight({
      viz: trackerDoc(),
      machines: { tracker: { actor } },
      defer: later.defer,
    });
    const bad: VizWatchMessage[] = [];
    const good: VizWatchMessage[] = [];
    watched?.connect((message) => {
      bad.push(message);
      JSON.parse("{");
    });
    watched?.connect((message) => good.push(message));
    actor.send(prOpened.create({ id: "1" }));
    later.flush();
    expect(bad.map((message) => message.kind)).toStrictEqual(["open"]);
    expect(steps(good).map((message) => message.last?.event)).toStrictEqual([
      undefined,
      "prOpened",
    ]);
  });

  test("every message given to send is deep-frozen, and every connection gets the same object", () => {
    const watched = watchRight({ viz: trackerDoc(), machines: { tracker: made() } });
    const first: VizWatchMessage[] = [];
    const second: VizWatchMessage[] = [];
    watched?.connect((message) => first.push(message));
    watched?.connect((message) => second.push(message));
    expect(first[0]).toBe(second[0]);
    expect(Object.isFrozen(first[0])).toBe(true);
    expect(Object.isFrozen(first[1])).toBe(true);
    expect(Object.isFrozen(steps(first)[0]?.state)).toBe(true);
  });

  test("dispose drops every connection, and a later connect sends nothing", () => {
    const watched = watchRight({ viz: trackerDoc(), machines: { tracker: made() } });
    const before: VizWatchMessage[] = [];
    watched?.connect((message) => before.push(message));
    const countBefore = before.length;
    watched?.dispose();
    const after: VizWatchMessage[] = [];
    const leave = watched?.connect((message) => after.push(message));
    expect(after).toStrictEqual([]);
    expect(before.length).toBe(countBefore);
    expect(() => leave?.()).not.toThrow();
  });

  test("the context and payload with no share are null, and with share the share's answer goes out", () => {
    const { actor } = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watchRight({
      viz: trackerDoc(),
      machines: { tracker: { actor } },
      share: (_value, at) => (at.field === "context" ? "shared" : NONE),
      defer: later.defer,
    });
    const sent: VizWatchMessage[] = [];
    watched?.connect((message) => sent.push(message));
    actor.send(prOpened.create({ id: "1" }));
    later.flush();
    expect(
      steps(sent).map((message) => [message.last?.context, message.state.context]),
    ).toStrictEqual([
      [undefined, "shared"],
      ["shared", "shared"],
    ]);
  });

  test("an entry never carries the event payload's message", () => {
    const { actor } = pullRequests(VirtualClock());
    const later = manualDefer();
    const watched = watchRight({
      viz: trackerDoc(),
      machines: { tracker: { actor } },
      defer: later.defer,
    });
    const sent: VizWatchMessage[] = [];
    watched?.connect((message) => sent.push(message));
    actor.send(prOpened.create({ id: "1" }));
    later.flush();
    const entries = steps(sent);
    const lastStep = entries[entries.length - 1]?.last;
    expect(Object.keys(lastStep ?? {})).toStrictEqual([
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

  test("a handler's error text is ERROR_NOT_SHARED with no share", () => {
    const goEvent = event("goEvent")();
    const idle = state("idle")();
    const clock = VirtualClock();
    const actor = Actor({
      clock,
      inputs: [goEvent],
      states: [idle],
      initial: idle,
      setup: (machine) => {
        machine.state(idle).on(goEvent, { handler: () => JSON.parse("{") });
      },
    });
    const viz = docOf({ ...machineOf("failing", { runs: RUNS }), initial: "idle" });
    const later = manualDefer();
    const watched = watchRight({ viz, machines: { failing: { actor } }, defer: later.defer });
    const sent: VizWatchMessage[] = [];
    watched?.connect((message) => sent.push(message));
    actor.send(goEvent.create());
    later.flush();
    const lastErrors = steps(sent).slice(-1);
    expect(lastErrors.map((message) => message.last?.error)).toStrictEqual([ERROR_NOT_SHARED]);
  });

  test("defer defaults to queueMicrotask: a turn's message arrives after the send returns", async () => {
    const { actor } = pullRequests(VirtualClock());
    const watched = watchRight({ viz: trackerDoc(), machines: { tracker: { actor } } });
    const sent: VizWatchMessage[] = [];
    watched?.connect((message) => sent.push(message));
    const before = sent.length;
    actor.send(prOpened.create({ id: "1" }));
    const during = sent.length;
    await new Promise((done) => setTimeout(done, 0));
    expect([before, during, sent.length]).toStrictEqual([before, before, before + 1]);
  });
});

describe("sseText", () => {
  test("one data line and a blank line, the message as JSON", () => {
    const message: VizWatchMessage = {
      kind: "step",
      machine: "tracker",
      last: NONE,
      after: [],
      state: { state: "watching", regions: {}, children: [], context: NONE, payload: NONE },
    };
    expect(sseText(message)).toBe(`data: ${JSON.stringify(message)}\n\n`);
  });

  test("a line break inside the message is escaped, so the text holds no other line break", () => {
    const message: VizWatchMessage = {
      kind: "step",
      machine: "tracker",
      last: NONE,
      after: [],
      state: { state: "watching", regions: {}, children: [], context: "a\nb", payload: NONE },
    };
    const text = sseText(message);
    expect(text.split("\n")).toStrictEqual([`data: ${JSON.stringify(message)}`, "", ""]);
    expect(text.startsWith("data: ")).toBe(true);
  });
});
