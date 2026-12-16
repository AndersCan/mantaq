import { describe, expect, test } from "vite-plus/test";
import type { VizDocument, VizWatchMessage } from "../../schema.ts";
import type { WatchNotice } from "../watch/mount-watch.ts";
import { nextMemory, statusText } from "./status-text.ts";
import type { StatusMemory } from "./status-text.ts";

const DOCUMENT_TEXT = `{"schemaVersion":20,"machines":[{"id":"pull","initial":"idle","regions":[],"maps":[],"actors":[],"states":[{"id":"idle"},{"id":"busy"}],"events":[],"outputs":[],"partOutputs":{}}]}`;
const DOCUMENT: VizDocument = JSON.parse(DOCUMENT_TEXT);
const SOURCE = "ws://localhost:8080/watch";
const TIME = new Date(2026, 11, 13, 9, 5, 7);
const LATER = new Date(2026, 11, 13, 9, 6, 0);

function clock(): () => Date {
  return () => LATER;
}

describe("nextMemory", () => {
  test("lost, retrying, with a viz and a quiet status: lost at now()", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: DOCUMENT };
    const input: WatchNotice = { kind: "lost", retrying: true };
    expect(nextMemory(before, { input, now: clock() })).toEqual({
      status: { kind: "lost", at: LATER },
      viz: DOCUMENT,
    });
  });

  test("unreadable: the viz is kept, whatever the status was", () => {
    const before: StatusMemory = { status: { kind: "reconnected", at: TIME }, viz: undefined };
    const input: WatchNotice = { kind: "unreadable", issues: [] };
    expect(nextMemory(before, { input, now: clock() })).toEqual({
      status: { kind: "unreadable" },
      viz: undefined,
    });
  });

  test("step naming a state the machine has, with no notDrawn before: unchanged", () => {
    const before: StatusMemory = { status: { kind: "quiet" }, viz: DOCUMENT };
    const input: VizWatchMessage = {
      kind: "step",
      machine: "pull",
      last: null,
      after: [],
      state: { state: "idle", regions: {}, children: [], context: {}, payload: null },
    };
    expect(nextMemory(before, { input, now: clock() })).toEqual({
      status: { kind: "quiet" },
      viz: DOCUMENT,
    });
  });
});

describe("statusText", () => {
  test("drawFailed: the text of drawFailedText for the machine and message", () => {
    expect(
      statusText({ kind: "drawFailed", machine: "pull", message: "no layout" }, { source: SOURCE }),
    ).toBe("This page could not draw pull: no layout.");
  });

  test("lost: the time has two digits in each part", () => {
    const early = new Date(2026, 11, 13, 1, 2, 3);
    expect(statusText({ kind: "lost", at: early }, { source: SOURCE })).toBe(
      "Lost ws://localhost:8080/watch at 01:02:03; the browser keeps retrying. Nothing after 01:02:03 is shown.",
    );
  });
});
