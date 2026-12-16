import { describe, expect, test } from "vite-plus/test";
import type { VizWatchMessage } from "../../schema.ts";
import { fakeEventSources } from "./fake-event-source.ts";
import type { WatchNotice } from "./mount-watch.ts";
import { sseConnect } from "./sse-connect.ts";

const door: VizWatchMessage = {
  kind: "step",
  machine: "door",
  last: null,
  after: [],
  state: { state: "closed", regions: {}, children: [], context: {}, payload: null },
};

describe("sseConnect", () => {
  test("a message string that is invalid JSON takes unreadable with the parser's issues", () => {
    const sources = fakeEventSources();
    const taken: (VizWatchMessage | WatchNotice)[] = [];
    sseConnect("/watch", { EventSource: sources.EventSource }).connect((input) =>
      taken.push(input),
    );
    sources.made()[0].message("{");
    expect(taken).toEqual([
      {
        kind: "unreadable",
        issues: [{ path: "$", message: expect.stringContaining("invalid JSON") }],
      },
    ]);
  });

  test("a message that is an array takes unreadable with expected object", () => {
    const sources = fakeEventSources();
    const taken: (VizWatchMessage | WatchNotice)[] = [];
    sseConnect("/watch", { EventSource: sources.EventSource }).connect((input) =>
      taken.push(input),
    );
    sources.made()[0].message("[]");
    expect(taken).toEqual([
      { kind: "unreadable", issues: [{ path: "$", message: "expected object" }] },
    ]);
  });

  test("a valid message is taken whole, not wrapped", () => {
    const sources = fakeEventSources();
    const taken: (VizWatchMessage | WatchNotice)[] = [];
    sseConnect("/watch", { EventSource: sources.EventSource }).connect((input) =>
      taken.push(input),
    );
    sources.made()[0].message(JSON.stringify(door));
    expect(taken).toEqual([door]);
  });

  test("an error after stop is not taken, and stop closes the source once", () => {
    const sources = fakeEventSources();
    const taken: (VizWatchMessage | WatchNotice)[] = [];
    const stop = sseConnect("/watch", { EventSource: sources.EventSource }).connect((input) =>
      taken.push(input),
    );
    const source = sources.made()[0];
    stop();
    stop();
    source.error(0);
    expect({ taken, closed: source.isClosed }).toEqual({ taken: [], closed: true });
  });
});
