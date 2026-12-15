import { describe, expect, test } from "vite-plus/test";
import type { VizDocument, VizWatchMessage } from "../../schema.ts";
import type { WatchNotice } from "../watch/mount-watch.ts";
import { nextMemory, statusText } from "./status-text.ts";
import type { StatusMemory } from "./status-text.ts";

const PULL_TEXT = `{"schemaVersion":20,"machines":[{"id":"pull","initial":"idle","regions":[],"maps":[],"actors":[],"states":[{"id":"idle"},{"id":"busy"},{"id":"done"}],"events":[],"outputs":[],"partOutputs":{}}]}`;
const PROTO_TEXT = `{"schemaVersion":20,"machines":[{"id":"__proto__","initial":"idle","regions":[],"maps":[],"actors":[],"states":[{"id":"idle"}],"events":[],"outputs":[],"partOutputs":{}}]}`;

const PULL: VizDocument = JSON.parse(PULL_TEXT);
const PROTO: VizDocument = JSON.parse(PROTO_TEXT);

const FIRST_TIME = new Date(2026, 11, 13, 9, 5, 7);
const SECOND_TIME = new Date(2026, 11, 13, 14, 30, 0);

const LOST_RETRYING: WatchNotice = JSON.parse('{"kind":"lost","retrying":true}');
const LOST_GAVE_UP: WatchNotice = JSON.parse('{"kind":"lost","retrying":false}');
const UNREADABLE: WatchNotice = JSON.parse(
  '{"kind":"unreadable","issues":[{"path":"$.machines[0]","message":"expected object"}]}',
);

function openOf(text: string): VizWatchMessage {
  const message: VizWatchMessage = JSON.parse(`{"kind":"open","viz":${text}}`);
  return message;
}

interface StepOfOptions {
  machine: string;
  state: string;
  regions: string;
  children: string;
}

function stepOf(options: StepOfOptions): VizWatchMessage {
  const message: VizWatchMessage = JSON.parse(
    `{"kind":"step","machine":${JSON.stringify(options.machine)},"last":null,"after":[],"state":{"state":${JSON.stringify(options.state)},"regions":${options.regions},"children":${options.children},"context":{},"payload":null}}`,
  );
  return message;
}

/** A clock that counts its calls and always returns `time`. */
function clock(time: Date) {
  let calls = 0;
  return {
    now: (): Date => {
      calls += 1;
      return time;
    },
    calls: (): number => calls,
  };
}

describe("nextMemory", () => {
  test("open: status quiet and viz the document when before has no viz", () => {
    const before: StatusMemory = { status: { kind: "waiting" }, viz: undefined };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: openOf(PULL_TEXT), now: c.now });
    expect(result).toEqual({ status: { kind: "quiet" }, viz: PULL });
  });

  test("open: status reconnected at now() when before has a viz", () => {
    const before: StatusMemory = { status: { kind: "lost", at: FIRST_TIME }, viz: PULL };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: openOf(PROTO_TEXT), now: c.now });
    expect(result).toEqual({ status: { kind: "reconnected", at: SECOND_TIME }, viz: PROTO });
  });

  test("open: reconnected even when the status before was quiet", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: openOf(PULL_TEXT), now: c.now });
    expect(result).toEqual({ status: { kind: "reconnected", at: SECOND_TIME }, viz: PULL });
  });

  test("lost, retrying false: unreachable, viz kept", () => {
    const before: StatusMemory = { status: { kind: "waiting" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: LOST_GAVE_UP, now: c.now });
    expect(result).toEqual({ status: { kind: "unreachable" }, viz: PULL });
    expect(c.calls()).toBe(0);
  });

  test("lost, retrying false: unreachable before any open", () => {
    const before: StatusMemory = { status: { kind: "waiting" }, viz: undefined };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: LOST_GAVE_UP, now: c.now });
    expect(result).toEqual({ status: { kind: "unreachable" }, viz: undefined });
  });

  test("lost, retrying, before.viz undefined: unchanged", () => {
    const before: StatusMemory = { status: { kind: "waiting" }, viz: undefined };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: LOST_RETRYING, now: c.now });
    expect(result).toEqual({ status: { kind: "waiting" }, viz: undefined });
    expect(c.calls()).toBe(0);
  });

  test("lost, retrying, status already lost: keeps the time of the first loss", () => {
    const before: StatusMemory = { status: { kind: "lost", at: FIRST_TIME }, viz: PULL };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: LOST_RETRYING, now: c.now });
    expect(result).toEqual({ status: { kind: "lost", at: FIRST_TIME }, viz: PULL });
    expect(c.calls()).toBe(0);
  });

  test("lost, retrying, otherwise: lost at now()", () => {
    const before: StatusMemory = { status: { kind: "reconnected", at: FIRST_TIME }, viz: PULL };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: LOST_RETRYING, now: c.now });
    expect(result).toEqual({ status: { kind: "lost", at: SECOND_TIME }, viz: PULL });
  });

  test("unreadable: status unreadable, viz kept, no time taken", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const result = nextMemory(before, { input: UNREADABLE, now: c.now });
    expect(result).toEqual({ status: { kind: "unreadable" }, viz: PULL });
    expect(c.calls()).toBe(0);
  });

  test("step: unchanged when before.viz is undefined", () => {
    const before: StatusMemory = { status: { kind: "waiting" }, viz: undefined };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "pull", state: "busy", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({ status: { kind: "waiting" }, viz: undefined });
    expect(c.calls()).toBe(0);
  });

  test("step: unchanged when machine is not a machine id of the document", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "ghost", state: "nowhere", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({ status: { kind: "quiet" }, viz: PULL });
    expect(c.calls()).toBe(0);
  });

  test("step: unchanged when machine is __proto__ and the document has no such machine", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({
      machine: "__proto__",
      state: "__proto__",
      regions: "{}",
      children: "[]",
    });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({ status: { kind: "quiet" }, viz: PULL });
    expect(c.calls()).toBe(0);
  });

  test("step: quiet when every state is drawn and status is notDrawn for this machine", () => {
    const before: StatusMemory = {
      status: { kind: "notDrawn", machine: "pull", state: "ghost" },
      viz: PULL,
    };
    const c = clock(SECOND_TIME);
    const input = stepOf({
      machine: "pull",
      state: "busy",
      regions: '{"x":"done"}',
      children: "[]",
    });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({ status: { kind: "quiet" }, viz: PULL });
  });

  test("step: quiet when machine is __proto__ and the document has it, every state drawn", () => {
    const before: StatusMemory = {
      status: { kind: "notDrawn", machine: "__proto__", state: "elsewhere" },
      viz: PROTO,
    };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "__proto__", state: "idle", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({ status: { kind: "quiet" }, viz: PROTO });
  });

  test("step: unchanged when every state is drawn and status is not notDrawn", () => {
    const before: StatusMemory = { status: { kind: "lost", at: FIRST_TIME }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "pull", state: "busy", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({ status: { kind: "lost", at: FIRST_TIME }, viz: PULL });
  });

  test("step: unchanged when every state is drawn and notDrawn names another machine", () => {
    const before: StatusMemory = {
      status: { kind: "notDrawn", machine: "other", state: "x" },
      viz: PULL,
    };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "pull", state: "busy", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({
      status: { kind: "notDrawn", machine: "other", state: "x" },
      viz: PULL,
    });
  });

  test("step: notDrawn with the machine and state when state.state is not a state of it", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "pull", state: "ghost", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({
      status: { kind: "notDrawn", machine: "pull", state: "ghost" },
      viz: PULL,
    });
  });

  test("step: state.state is checked before the regions", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({
      machine: "pull",
      state: "ghost0",
      regions: '{"x":"ghost1"}',
      children: "[]",
    });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({
      status: { kind: "notDrawn", machine: "pull", state: "ghost0" },
      viz: PULL,
    });
  });

  test("step: region values are checked in Object.keys order", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({
      machine: "pull",
      state: "busy",
      regions: '{"b":"ghost2","a":"ghost1"}',
      children: "[]",
    });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({
      status: { kind: "notDrawn", machine: "pull", state: "ghost2" },
      viz: PULL,
    });
  });

  test("step: children states are checked after the regions, in order", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({
      machine: "pull",
      state: "busy",
      regions: '{"x":"done"}',
      children: '[{"map":"m","key":"1","state":"ghost3"},{"map":"m","key":"2","state":"ghost4"}]',
    });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({
      status: { kind: "notDrawn", machine: "pull", state: "ghost3" },
      viz: PULL,
    });
  });

  test("step: a state id the document lacks is notDrawn, even toString", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "pull", state: "toString", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({
      status: { kind: "notDrawn", machine: "pull", state: "toString" },
      viz: PULL,
    });
  });

  test("step: a state id __proto__ the document lacks is notDrawn", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const c = clock(SECOND_TIME);
    const input = stepOf({ machine: "pull", state: "__proto__", regions: "{}", children: "[]" });
    const result = nextMemory(before, { input, now: c.now });
    expect(result).toEqual({
      status: { kind: "notDrawn", machine: "pull", state: "__proto__" },
      viz: PULL,
    });
  });

  test("before is not changed by the call", () => {
    const before: StatusMemory = { status: { kind: "lost", at: FIRST_TIME }, viz: PULL };
    const c = clock(SECOND_TIME);
    nextMemory(before, { input: openOf(PROTO_TEXT), now: c.now });
    expect(before).toEqual({ status: { kind: "lost", at: FIRST_TIME }, viz: PULL });
  });
});

describe("statusText", () => {
  const SOURCE = "ws://localhost:8080/watch";

  test("waiting: names the source as it is", () => {
    expect(statusText({ kind: "waiting" }, { source: SOURCE })).toBe(
      "Waiting for ws://localhost:8080/watch to send its machines.",
    );
  });

  test("quiet: no text", () => {
    expect(statusText({ kind: "quiet" }, { source: SOURCE })).toBeUndefined();
  });

  test("lost: source and the local time as hh:mm:ss, twice", () => {
    expect(statusText({ kind: "lost", at: FIRST_TIME }, { source: SOURCE })).toBe(
      "Lost ws://localhost:8080/watch at 09:05:07; the browser keeps retrying. Nothing after 09:05:07 is shown.",
    );
  });

  test("lost: midnight is 00, not 24", () => {
    const midnight = new Date(2026, 11, 13, 0, 0, 0);
    expect(statusText({ kind: "lost", at: midnight }, { source: SOURCE })).toBe(
      "Lost ws://localhost:8080/watch at 00:00:00; the browser keeps retrying. Nothing after 00:00:00 is shown.",
    );
  });

  test("time: hours up to 23, the milliseconds are not shown", () => {
    const late = new Date(2026, 11, 13, 23, 59, 59, 999);
    expect(statusText({ kind: "reconnected", at: late }, { source: SOURCE })).toBe(
      "Reconnected at 23:59:59; steps from before are not listed.",
    );
  });

  test("lost: source with markup goes in as it is, no escaping", () => {
    expect(statusText({ kind: "lost", at: FIRST_TIME }, { source: "<b>&amp;</b>" })).toBe(
      "Lost <b>&amp;</b> at 09:05:07; the browser keeps retrying. Nothing after 09:05:07 is shown.",
    );
  });

  test("unreachable: source and the reload sentence", () => {
    expect(statusText({ kind: "unreachable" }, { source: SOURCE })).toBe(
      "Could not connect to ws://localhost:8080/watch. Reload to try again.",
    );
  });

  test("reconnected: the local time and the steps sentence", () => {
    expect(statusText({ kind: "reconnected", at: SECOND_TIME }, { source: SOURCE })).toBe(
      "Reconnected at 14:30:00; steps from before are not listed.",
    );
  });

  test("unreadable: source and the versions sentence", () => {
    expect(statusText({ kind: "unreadable" }, { source: SOURCE })).toBe(
      "ws://localhost:8080/watch sent a message this page cannot read; the page and the app may use different mantaq versions.",
    );
  });

  test("notDrawn: machine and state inserted as they are", () => {
    expect(
      statusText({ kind: "notDrawn", machine: "pull", state: "ghost" }, { source: SOURCE }),
    ).toBe(
      "pull is in ghost, which this page's diagram does not have; rebuild viz.json from the running code.",
    );
  });

  test("notDrawn: markup in machine and state goes in as it is", () => {
    expect(statusText({ kind: "notDrawn", machine: "a<b", state: "x&y" }, { source: SOURCE })).toBe(
      "a<b is in x&y, which this page's diagram does not have; rebuild viz.json from the running code.",
    );
  });

  test("drawFailed: machine and message inserted as they are", () => {
    expect(
      statusText({ kind: "drawFailed", machine: "pull", message: "no layout" }, { source: SOURCE }),
    ).toBe("This page could not draw pull: no layout.");
  });
});
