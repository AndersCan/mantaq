import { describe, expect, test } from "vite-plus/test";
import type { SseConnectOptions } from "./sse-connect.ts";
import { fakeEventSources } from "./fake-event-source.ts";

// The browser's EventSource fits where the fake does.
type BrowserFits = typeof EventSource extends SseConnectOptions["EventSource"] ? true : false;
const browserFits: BrowserFits = true;

describe("fakeEventSources", () => {
  test("the browser's EventSource has the shape sseConnect takes", () => {
    expect(browserFits).toBe(true);
  });

  test("records each source it makes, with its url, connecting", () => {
    const fakes = fakeEventSources();
    const first = new fakes.EventSource("/a");
    const second = new fakes.EventSource("/b");
    expect(fakes.made().map((source) => [source.url, source.readyState])).toEqual([
      ["/a", 0],
      ["/b", 0],
    ]);
    expect(fakes.made()).toEqual([first, second]);
  });

  test("a message reaches only the message listeners", () => {
    const source = new (fakeEventSources().EventSource)("/a");
    const heard: unknown[] = [];
    source.addEventListener("message", (event) => heard.push(["message", event.data]));
    source.addEventListener("error", () => heard.push(["error"]));
    source.message("{}");
    expect(heard).toEqual([["message", "{}"]]);
  });

  test("an error sets readyState first, then reaches only the error listeners", () => {
    const source = new (fakeEventSources().EventSource)("/a");
    const heard: unknown[] = [];
    source.addEventListener("message", () => heard.push("message"));
    source.addEventListener("error", () => heard.push(source.readyState));
    source.error(2);
    expect(heard).toEqual([2]);
  });

  test("close marks the source closed", () => {
    const source = new (fakeEventSources().EventSource)("/a");
    source.close();
    expect([source.isClosed, source.readyState]).toEqual([true, 2]);
  });
});
