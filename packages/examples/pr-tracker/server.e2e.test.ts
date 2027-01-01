/**
 * The PR tracker end to end: `mantaq-viz` writes its viz.json, `watch` follows
 * the running tracker, and the plain Node server sends the page and the stream.
 */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import { VirtualClock } from "@mantaq/core";
import { Either } from "@mantaq/utils";
import {
  parseViz,
  type VizActorState,
  type VizLiveStep,
  type VizWatchMessage,
  type Watch,
  watch,
} from "@mantaq/viz";
import { beforeAll, describe, expect, test, vi } from "vite-plus/test";
import { prApproved, prOpened, prTracker } from "./pr-tracker.ts";
import { share, trackerServer } from "./server.ts";

const BIN = join(import.meta.dirname, "..", "node_modules", ".bin", "mantaq-viz");

/** Runs `mantaq-viz pr-tracker/pr-tracker.ts` as a shell would, and returns what it printed. */
async function vizJsonText(): Promise<string> {
  const ran = await promisify(execFile)(BIN, ["pr-tracker/pr-tracker.ts"], {
    cwd: join(import.meta.dirname, ".."),
  });
  return ran.stdout;
}

/** Reads server-sent events from a response body, one `data:` message at a time. */
function sseReader(body: ReadableStream<Uint8Array>): () => Promise<VizWatchMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  return async function next() {
    let end = buffered.indexOf("\n\n");
    while (end === -1) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error("the stream ended");
      buffered += decoder.decode(chunk.value, { stream: true });
      end = buffered.indexOf("\n\n");
    }
    const event = buffered.slice(0, end);
    buffered = buffered.slice(end + 2);
    return JSON.parse(event.replace(/^data: /gm, ""));
  };
}

/** The tracker's context: shared, as `share` lets it leave the process. */
interface Counts {
  open: number;
  merged: number;
}

/** Where the tracker is, with its pull requests by key and the state each is in. */
function tracker(counts: Counts, prs: Record<string, string> = {}): VizActorState {
  const children = Object.entries(prs).map(([key, state]) => ({
    map: "prs",
    key,
    state: `prs.${state}`,
  }));
  return { state: "tracking", regions: {}, children, context: { ...counts }, payload: null };
}

/** A report the tracker took in `tracking`, with the counts after it. */
function trackerEntry(event: string, counts: Counts): VizLiveStep {
  const context = { ...counts };
  return {
    from: "tracking",
    event,
    to: "tracking",
    outcome: "stay",
    effects: [],
    context,
    error: null,
    sent: [],
  };
}

interface PrMove {
  key: string;
  event: string;
  from: string;
  to: string;
}

/** A pull request's own step, while the tracker counts one open. */
function prEntry(move: PrMove): VizLiveStep {
  return {
    from: `prs.${move.from}`,
    event: move.event,
    to: `prs.${move.to}`,
    outcome: "transition",
    actor: { map: "prs", key: move.key },
    effects: [],
    context: { open: 1, merged: 0 },
    error: null,
    sent: [],
  };
}

interface StepAt {
  /** Absent for a step message sent on connect, where the tracker is before any step. */
  last: VizLiveStep | undefined;
  after?: VizLiveStep[];
  at: VizActorState;
}

/** A step message of the tracker. */
function step(message: StepAt): VizWatchMessage {
  return {
    kind: "step",
    machine: "prTracker",
    last: message.last ?? null,
    after: message.after ?? [],
    state: message.at,
  };
}

describe("PR tracker server", () => {
  // The CLI runs in a hook, not the test body: its own limit covers the TypeScript load, and the test keeps the 5s default for the server.
  let vizText = "";
  beforeAll(async () => {
    vizText = await vizJsonText();
  });

  test("the server sends the page, then the tracker's open message and each step it takes", async () => {
    const parsed = parseViz(vizText);
    if (Either.isLeft(parsed)) throw new Error(parsed[0][0]?.message);
    const made = prTracker.create({ clock: VirtualClock() });
    const watched = watch({ viz: parsed[1], machines: { prTracker: made }, share });
    if (Either.isLeft(watched)) throw new Error(watched[0][0]?.message);
    const watching = watched[1];
    let stopped = 0;
    const counted: Watch = {
      connect: (send) => {
        const stopIt = watching.connect(send);
        return () => {
          stopped += 1;
          stopIt();
        };
      },
      dispose: () => watching.dispose(),
    };
    const server = trackerServer({ watched: counted, css: ".viz {}", pageJs: "/* page */" });
    await new Promise<void>((listening) => server.listen(0, listening));
    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    const base = `http://localhost:${port}`;

    const page = await fetch(`${base}/`);
    const script = await fetch(`${base}/page.js`);
    const missing = await fetch(`${base}/viz.json`);
    const stop = new AbortController();
    const stream = await fetch(`${base}/watch`, { signal: stop.signal });
    const next = sseReader(stream.body ?? new ReadableStream());
    const open = await next();
    const now = await next();
    made.actor.send(prOpened.create({ id: "#101" }));
    const openedStep = await next();
    made.actor.send(prApproved.create({ id: "#101" }));
    const approvedStep = await next();
    stop.abort();
    await vi.waitFor(() => expect(stopped).toBe(1));
    await new Promise<void>((closed) => server.close(() => closed()));
    counted.dispose();

    expect({
      page: (await page.text()).match(/<main[^>]*><\/main>|<script[^>]*>|<style>.*<\/style>/g),
      script: [script.headers.get("content-type"), await script.text()],
      missing: missing.status,
      stream: [stream.headers.get("content-type"), stream.headers.get("cache-control")],
      open: open.kind === "open" && open.viz.machines.map((machine) => machine.id),
      now,
      openedStep,
      approvedStep,
    }).toEqual({
      page: [
        "<style>.viz {}</style>",
        '<main id="app" data-watch="/watch"></main>',
        '<script type="module" src="/page.js">',
      ],
      script: ["text/javascript", "/* page */"],
      missing: 404,
      stream: ["text/event-stream", "no-cache"],
      open: ["prTracker"],
      now: step({ last: undefined, at: tracker({ open: 0, merged: 0 }) }),
      openedStep: step({
        last: trackerEntry("prOpened", { open: 1, merged: 0 }),
        at: tracker({ open: 1, merged: 0 }, { "#101": "inReview" }),
      }),
      approvedStep: step({
        last: trackerEntry("prApproved", { open: 1, merged: 0 }),
        after: [prEntry({ key: "#101", event: "approve", from: "inReview", to: "approved" })],
        at: tracker({ open: 1, merged: 0 }, { "#101": "approved" }),
      }),
    });
  });
});
