// @vitest-environment happy-dom
import type { VizDocument, VizMachine } from "../schema.ts";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../viewer/groups/shop-machines.ts";
import { fakeEventSources } from "../viewer/watch/fake-event-source.ts";
import { mountVizText, showIssues } from "../viewer/embed.ts";
import { startPage } from "./start-page.ts";
import type { PageResponse } from "./start-page.ts";

const shop: VizMachine = machineOf({
  states: [stateOf("inCart", { initial: true }), stateOf("done", { final: true })],
  edges: [edgeOf("inCart", { event: "checkout", to: "done" })],
});

const shopDoc: VizDocument = { schemaVersion: VIZ_SCHEMA_VERSION, machines: [shop] };
const shopText: string = JSON.stringify(shopDoc);

interface IssuesHtmlOptions {
  message: string;
}

interface ViewerHtmlOptions {
  text: string;
}

interface FakeFetch {
  fetch: (url: string) => Promise<PageResponse>;
  asked: string[];
}

function rootWith(attributes: Record<string, string>): HTMLElement {
  const root = document.createElement("div");
  for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
  document.body.append(root);
  return root;
}

/** A fake `fetch` that records each url it is asked for and answers with `respond`. */
function fakeFetch(respond: (url: string) => Promise<PageResponse>): FakeFetch {
  const asked: string[] = [];
  return {
    fetch: (url: string) => {
      asked.push(url);
      return respond(url);
    },
    asked,
  };
}

function answering(text: string): () => Promise<PageResponse> {
  return () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(text) });
}

function issuesHtml(source: string, options: IssuesHtmlOptions): string {
  const reference = document.createElement("div");
  showIssues(reference, { source, issues: [{ path: "$", message: options.message }] });
  return reference.innerHTML;
}

/** The markup without the number each drawing gives its own arrowhead. */
function markupOf(root: Element): string {
  return root.innerHTML.replaceAll(/viz-arrow-\d+/g, "viz-arrow");
}

function viewerHtmlOf(source: string, options: ViewerHtmlOptions): string {
  const reference = document.createElement("div");
  mountVizText(reference, { source, text: options.text });
  return markupOf(reference);
}

function throwingFetch(): Promise<PageResponse> {
  return JSON.parse("{");
}

function rejectingFetch(): Promise<PageResponse> {
  return Promise.reject(JSON.parse("{"));
}

describe("startPage", () => {
  test("data-viz is checked before data-watch: only the document is fetched", async () => {
    const root = rootWith({ "data-viz": "/a.json", "data-watch": "/w" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect({ fetched: fake.asked, streams: sse.made().map((each) => each.url) }).toEqual({
      fetched: ["/a.json"],
      streams: [],
    });
  });

  test("data-watch opens a stream when there is no data-viz", async () => {
    const root = rootWith({ "data-watch": "/w" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect({ fetched: fake.asked, streams: sse.made().map((each) => each.url) }).toEqual({
      fetched: [],
      streams: ["/w"],
    });
  });

  test("an empty data-viz attribute counts as present and is fetched as an empty url", async () => {
    const root = rootWith({ "data-viz": "" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect({ fetched: fake.asked, streams: sse.made().length }).toEqual({
      fetched: [""],
      streams: 0,
    });
  });

  test("an empty data-watch attribute counts as present and opens a stream at an empty url", async () => {
    const root = rootWith({ "data-watch": "" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect({ fetched: fake.asked, streams: sse.made().map((each) => each.url) }).toEqual({
      fetched: [],
      streams: [""],
    });
  });

  test("the attribute value is used as written, never resolved against the page address", async () => {
    const root = rootWith({ "data-watch": "./live/../feed?x=a b" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(sse.made().map((each) => each.url)).toEqual(["./live/../feed?x=a b"]);
  });

  test("a page with neither data-viz nor data-watch lists the page issue and fetches nothing", async () => {
    const root = rootWith({});
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect({ html: root.innerHTML, fetched: fake.asked, streams: sse.made().length }).toEqual({
      html: issuesHtml("page", {
        message:
          "no data-viz or data-watch on the page; add data-viz with the viz file path or data-watch with the stream URL, then reload",
      }),
      fetched: [],
      streams: 0,
    });
  });

  test("a document fetch that throws shows a network error for its url", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    await startPage(root, {
      fetch: throwingFetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/a.json", {
        message: "network error; check that the data-viz file is served and reachable, then reload",
      }),
    );
  });

  test("a document fetch that rejects shows a network error for its url", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    await startPage(root, {
      fetch: rejectingFetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/a.json", {
        message: "network error; check that the data-viz file is served and reachable, then reload",
      }),
    );
  });

  test("a response that is not ok shows its HTTP status and its text is never read", async () => {
    const root = rootWith({ "data-viz": "/missing.json" });
    const sse = fakeEventSources();
    let textReads = 0;
    const fake = fakeFetch(() =>
      Promise.resolve({
        ok: false,
        status: 404,
        text: () => {
          textReads += 1;
          return Promise.resolve(shopText);
        },
      }),
    );
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect({ html: root.innerHTML, textReads }).toEqual({
      html: issuesHtml("/missing.json", {
        message:
          "HTTP 404; check that the data-viz path names a file the server serves, then reload",
      }),
      textReads: 0,
    });
  });

  test("a body whose text rejects shows a network error for its url", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    const fake = fakeFetch(() =>
      Promise.resolve({ ok: true, status: 200, text: () => Promise.reject(JSON.parse("{")) }),
    );
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/a.json", {
        message: "network error; check that the data-viz file is served and reachable, then reload",
      }),
    );
  });

  test("a fetched document is mounted as mountVizText mounts the same text", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(markupOf(root)).toEqual(viewerHtmlOf("/a.json", { text: shopText }));
  });

  test("fetched text that is not viz JSON is reported by mountVizText, with the url as source", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering("{"));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(markupOf(root)).toEqual(viewerHtmlOf("/a.json", { text: "{" }));
  });

  test("a document page fetches once and resolves to a stop that leaves the root as it is", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    const stop = await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    const before = root.innerHTML;
    stop();
    expect({ fetched: fake.asked, sameAfterStop: root.innerHTML === before }).toEqual({
      fetched: ["/a.json"],
      sameAfterStop: true,
    });
  });

  test("a data-watch page does not fetch and opens its source once at the attribute's url", async () => {
    const root = rootWith({ "data-watch": "/w" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect({ fetched: fake.asked, streams: sse.made().map((each) => each.url) }).toEqual({
      fetched: [],
      streams: ["/w"],
    });
  });

  test("a data-watch page resolves to the stop mountWatch returned, which closes its source", async () => {
    const root = rootWith({ "data-watch": "/w" });
    const sse = fakeEventSources();
    const fake = fakeFetch(answering(shopText));
    const stop = await startPage(root, {
      fetch: fake.fetch,
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    const [source] = sse.made();
    const closedBefore = source.isClosed;
    stop();
    expect({ closedBefore, closedAfter: source.isClosed }).toEqual({
      closedBefore: false,
      closedAfter: true,
    });
  });

  test("a data-watch page whose EventSource constructor throws shows that error's text for its url", async () => {
    const root = rootWith({ "data-watch": "/w" });
    class Broken {
      readonly readyState = 0;
      constructor(_url: string) {
        JSON.parse("{");
      }
      addEventListener(..._args: unknown[]): void {
        return;
      }
      close(): void {
        return;
      }
    }
    let parseError = "";
    try {
      JSON.parse("{");
    } catch (error: unknown) {
      parseError = String(error);
    }
    await startPage(root, {
      fetch: answering(shopText),
      EventSource: Broken,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/w", {
        message: `${parseError}; check the data-watch URL is served, then reload`,
      }),
    );
  });
});
