// @vitest-environment happy-dom
import type { VizActorState, VizDocument, VizWatchMessage } from "../schema.ts";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../viewer/groups/shop-machines.ts";
import { fakeEventSources } from "../viewer/watch/fake-event-source.ts";
import { pageHtml } from "../html.ts";
import type { PageParts } from "../html.ts";
import { serializeViz } from "../serialize.ts";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import { fakeFetch } from "./fake-fetch.ts";

/** A pull request: open, then reviewing, then merged. */
function pullDocument(): VizDocument {
  const machine = machineOf({
    states: [
      stateOf("open", { initial: true }),
      stateOf("reviewing"),
      stateOf("merged", { final: true }),
    ],
    edges: [
      edgeOf("open", { event: "REVIEW", to: "reviewing" }),
      edgeOf("reviewing", { event: "MERGE", to: "merged" }),
    ],
  });
  return { schemaVersion: VIZ_SCHEMA_VERSION, machines: [{ ...machine, id: "pull" }] };
}

/** Puts the page `pageHtml` writes in this document and runs `page.js`'s own entry. */
async function openPage(source: PageParts["source"]): Promise<HTMLElement> {
  const html = pageHtml({
    source,
    script: { url: "/page.js" },
    css: { text: ".viz { margin: 0 }" },
  });
  // The test runs the entry itself, so the page's own script element is left out.
  document.body.innerHTML = html.replace(/<script[^>]*><\/script>/, "");
  vi.resetModules();
  await import("./page-main.ts");
  const root = document.querySelector<HTMLElement>("#app");
  expect(root).not.toBeNull();
  return root ?? document.body;
}

function sse(message: VizWatchMessage): string {
  return JSON.stringify(message);
}

function actorState(state: string): VizActorState {
  return { state, regions: {}, children: [], context: null, payload: null };
}

/** The browser's own globals, put back after each test. */
const BROWSER = { fetch: globalThis.fetch, EventSource: globalThis.EventSource };

/** Gives the page's entry these in place of the browser's `fetch` and `EventSource`. */
function useBrowser(fakes: Partial<Record<keyof typeof BROWSER, unknown>>): void {
  Object.assign(globalThis, fakes);
}

afterEach(() => {
  Object.assign(globalThis, BROWSER);
  document.body.innerHTML = "";
});

describe("page.js on the page pageHtml writes", () => {
  test("a viz source draws the document the page fetched", async () => {
    const fake = fakeFetch({ "/viz.json": { text: serializeViz(pullDocument()) } });
    const sources = fakeEventSources();
    useBrowser({ fetch: fake.fetch, EventSource: sources.EventSource });
    const root = await openPage({ viz: "/viz.json" });
    await vi.waitFor(() => expect(root.querySelector("svg.graph")).not.toBeNull());
    expect({
      asked: fake.asked(),
      diagram: root.querySelector("svg.graph")?.getAttribute("aria-label"),
      streams: sources.made().length,
    }).toEqual({ asked: ["/viz.json"], diagram: "machine pull", streams: 0 });
  });

  test("a watch source shows where the app's machine is and each step it sends", async () => {
    const fake = fakeFetch({});
    const sources = fakeEventSources();
    useBrowser({ fetch: fake.fetch, EventSource: sources.EventSource });
    const root = await openPage({ watch: "/watch" });
    await vi.waitFor(() => expect(sources.made()).toHaveLength(1));
    const [stream] = sources.made();
    stream?.message(sse({ kind: "open", viz: pullDocument() }));
    stream?.message(
      sse({ kind: "step", machine: "pull", last: null, after: [], state: actorState("open") }),
    );
    stream?.message(
      sse({
        kind: "step",
        machine: "pull",
        last: {
          from: "open",
          event: "REVIEW",
          to: "reviewing",
          outcome: "transition",
          effects: [],
          sent: [],
          context: null,
          error: null,
        },
        after: [],
        state: actorState("reviewing"),
      }),
    );
    expect({
      url: stream?.url,
      asked: fake.asked(),
      current: root.querySelector(".explore")?.getAttribute("data-current"),
      rows: [...root.querySelectorAll("[data-step]")].map((row) => row.getAttribute("data-step")),
    }).toEqual({ url: "/watch", asked: [], current: "reviewing", rows: ["1"] });
  });
});
