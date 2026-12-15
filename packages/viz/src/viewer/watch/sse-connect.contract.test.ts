import { describe, expect, test } from "vite-plus/test";
import type { VizWatchMessage } from "../../schema.ts";
import type { FakeEventSources } from "./fake-event-source.ts";
import { fakeEventSources } from "./fake-event-source.ts";
import type { WatchNotice } from "./mount-watch.ts";
import { sseConnect, WATCH_MAX_MESSAGE_CHARS } from "./sse-connect.ts";

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

const door: VizWatchMessage = {
  kind: "step",
  machine: "door",
  last: null,
  after: [],
  state: { state: "closed", regions: {}, children: [], context: {}, payload: null },
};

type Taken = VizWatchMessage | WatchNotice;

interface StartOptions {
  url?: string;
}

function start(sources: FakeEventSources, options: StartOptions = {}) {
  const connection = sseConnect(options.url ?? "/watch", { EventSource: sources.EventSource });
  const taken: Taken[] = [];
  const stop = connection.connect((input) => {
    taken.push(input);
  });
  return { taken, stop, source: sources.made()[0] };
}

describe("sseConnect", () => {
  test("source is the url as given", () => {
    expect(sseConnect("/watch/door", { EventSource: fakeEventSources().EventSource }).source).toBe(
      "/watch/door",
    );
  });

  test("makes no EventSource before connect", () => {
    const sources = fakeEventSources();
    sseConnect("/watch", { EventSource: sources.EventSource });
    expect(sources.made()).toEqual([]);
  });

  test("makes one new EventSource with the url per connect call", () => {
    const sources = fakeEventSources();
    const connection = sseConnect("/watch", { EventSource: sources.EventSource });
    connection.connect(() => undefined);
    connection.connect(() => undefined);
    expect(sources.made().map((each) => each.url)).toEqual(["/watch", "/watch"]);
  });

  test("a message string of exactly WATCH_MAX_MESSAGE_CHARS characters is parsed and taken", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.message(JSON.stringify(door).padEnd(WATCH_MAX_MESSAGE_CHARS, " "));
    expect(taken).toEqual([door]);
  });

  test("a message string longer than WATCH_MAX_MESSAGE_CHARS is not parsed; take gets unreadable with the length issue", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.message(JSON.stringify(door).padEnd(WATCH_MAX_MESSAGE_CHARS + 1, " "));
    expect(taken).toEqual([
      {
        kind: "unreadable",
        issues: [{ path: "$", message: "longer than 1000000 characters" }],
      },
    ]);
  });

  test("message length is counted in UTF-16 code units, not code points", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    // One astral character: 2 code units, 1 code point. Padded to WATCH_MAX_MESSAGE_CHARS + 1 code units.
    source.message(
      JSON.stringify({ ...door, machine: "\u{1F642}" }).padEnd(WATCH_MAX_MESSAGE_CHARS + 1, " "),
    );
    expect(taken).toEqual([
      {
        kind: "unreadable",
        issues: [{ path: "$", message: "longer than 1000000 characters" }],
      },
    ]);
  });

  test("a message string that parses to a message is taken as that message", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.message(JSON.stringify(door));
    expect(taken).toEqual([door]);
  });

  test("a message string that is not a valid message: take gets unreadable with the parser's issues", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.message("7");
    expect(taken).toEqual([
      { kind: "unreadable", issues: [{ path: "$", message: "expected object" }] },
    ]);
  });

  test("a message whose data is not a string: take gets unreadable with expected text", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.message(42);
    expect(taken).toEqual([
      { kind: "unreadable", issues: [{ path: "$", message: "expected text" }] },
    ]);
  });

  test("an error with readyState 2 (CLOSED) takes lost with retrying false", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.error(CLOSED);
    expect(taken).toEqual([{ kind: "lost", retrying: false }]);
  });

  test("an error with readyState 0 (CONNECTING) takes lost with retrying true", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.error(CONNECTING);
    expect(taken).toEqual([{ kind: "lost", retrying: true }]);
  });

  test("an error with readyState 1 (OPEN) takes lost with retrying true", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.error(OPEN);
    expect(taken).toEqual([{ kind: "lost", retrying: true }]);
  });

  test("each error event is passed on", () => {
    const sources = fakeEventSources();
    const { taken, source } = start(sources);
    source.error(CONNECTING);
    source.error(CLOSED);
    expect(taken).toEqual([
      { kind: "lost", retrying: true },
      { kind: "lost", retrying: false },
    ]);
  });

  test("the stop connect returns calls close() on the source", () => {
    const sources = fakeEventSources();
    const { stop, source } = start(sources);
    stop();
    expect(source.isClosed).toBe(true);
  });

  test("the stop called again does nothing: close() is called once", () => {
    const base = fakeEventSources();
    let closeCalls = 0;
    class Counting extends base.EventSource {
      close(): void {
        closeCalls += 1;
        super.close();
      }
    }
    const connection = sseConnect("/watch", { EventSource: Counting });
    const stop = connection.connect(() => undefined);
    stop();
    stop();
    expect(closeCalls).toBe(1);
  });

  test("after the stop, events reach take no more", () => {
    const sources = fakeEventSources();
    const { taken, stop, source } = start(sources);
    source.message(JSON.stringify(door));
    stop();
    source.message(JSON.stringify(door));
    source.error(CONNECTING);
    expect(taken).toEqual([door]);
  });

  test("the browser's own reconnect is the only retry: an error makes no new EventSource", () => {
    const sources = fakeEventSources();
    const { source } = start(sources);
    source.error(CONNECTING);
    expect(sources.made()).toHaveLength(1);
  });
});
