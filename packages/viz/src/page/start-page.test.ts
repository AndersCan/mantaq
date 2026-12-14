// @vitest-environment happy-dom
import type { VizDocument, VizMachine } from "../schema.ts";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../viewer/groups/shop-machines.ts";
import { fakeEventSources } from "../viewer/watch/fake-event-source.ts";
import { showIssues } from "../viewer/embed.ts";
import { startPage } from "./start-page.ts";
import type { PageResponse } from "./start-page.ts";

const shop: VizMachine = machineOf({
  states: [stateOf("inCart", { initial: true }), stateOf("done", { final: true })],
  edges: [edgeOf("inCart", { event: "checkout", to: "done" })],
});

const shopDoc: VizDocument = { schemaVersion: VIZ_SCHEMA_VERSION, machines: [shop] };
const shopText: string = JSON.stringify(shopDoc);

function rootWith(attributes: Record<string, string>): HTMLElement {
  const root = document.createElement("div");
  for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
  document.body.append(root);
  return root;
}

interface IssuesHtmlOptions {
  message: string;
}

function issuesHtml(source: string, options: IssuesHtmlOptions): string {
  const reference = document.createElement("div");
  showIssues(reference, { source, issues: [{ path: "$", message: options.message }] });
  return reference.innerHTML;
}

function answeringStatus(status: number): () => Promise<PageResponse> {
  return () =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      text: () => Promise.resolve(shopText),
    });
}

describe("startPage", () => {
  test("a non-2xx status other than 404 is shown with that status number", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    await startPage(root, {
      fetch: answeringStatus(500),
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/a.json", {
        message:
          "HTTP 500; check that the data-viz path names a file the server serves, then reload",
      }),
    );
  });

  test("a text() that throws synchronously shows a network error for its url", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    await startPage(root, {
      fetch: () =>
        Promise.resolve({
          ok: true,
          status: 200,
          text: (): Promise<string> => {
            throw new Error("boom");
          },
        }),
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/a.json", {
        message: "network error; check that the data-viz file is served and reachable, then reload",
      }),
    );
  });

  test("a fetch that throws synchronously shows a network error for its url", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    await startPage(root, {
      fetch: (): Promise<PageResponse> => {
        throw new Error("boom");
      },
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/a.json", {
        message: "network error; check that the data-viz file is served and reachable, then reload",
      }),
    );
  });

  test("a stream whose EventSource throws an Error shows String of it for its url", async () => {
    const root = rootWith({ "data-watch": "/w" });
    class Broken {
      readonly readyState = 0;
      constructor(_url: string) {
        throw new Error("boom");
      }
      addEventListener(..._args: unknown[]): void {
        return;
      }
      close(): void {
        return;
      }
    }
    await startPage(root, {
      fetch: () => Promise.reject(new Error("unused")),
      EventSource: Broken,
      now: () => new Date(0),
    });
    expect(root.innerHTML).toEqual(
      issuesHtml("/w", { message: "Error: boom; check the data-watch URL is served, then reload" }),
    );
  });

  test("a page with neither attribute resolves to a stop that can be called", async () => {
    const root = rootWith({});
    const stop = await startPage(root, {
      fetch: () => Promise.reject(new Error("unused")),
      EventSource: fakeEventSources().EventSource,
      now: () => new Date(0),
    });
    expect(() => {
      stop();
      stop();
    }).not.toThrow();
  });

  test("a document's stop can be called twice and leaves the mounted viewer in place", async () => {
    const root = rootWith({ "data-viz": "/a.json" });
    const sse = fakeEventSources();
    const stop = await startPage(root, {
      fetch: () =>
        Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(shopText) }),
      EventSource: sse.EventSource,
      now: () => new Date(0),
    });
    const before = root.innerHTML;
    stop();
    stop();
    expect({ same: root.innerHTML === before, streams: sse.made().length }).toEqual({
      same: true,
      streams: 0,
    });
  });
});
