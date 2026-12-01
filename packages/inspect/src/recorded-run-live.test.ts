// @vitest-environment happy-dom
import { Actor, event, machine, state, VirtualClock } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";
import { serializeViz } from "@mantaq/viz";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { timed as timedMachine } from "./fixtures/timed.ts";
import { inspect, inspectModule, vizDocument } from "./index.ts";
import { mountDriven } from "./live-page.ts";

const idle = state("idle")();
const counting = state("counting")();
const start = event("start")();
const ticked = event("ticked")();

const ticker = machine("ticker", {
  create: ({ clock }) =>
    Actor({
      inputs: [start],
      internal: [ticked],
      states: [idle, counting],
      initial: idle,
      clock,
      setup: (m) => {
        m.on(idle, { event: start, to: [counting], handler: () => ({ state: counting }) });
        m.on(counting, { event: ticked, to: [counting], handler: () => ({ state: counting }) });
        m.effect(counting, {
          name: "tick",
          sends: [ticked],
          fn: (input) => withTimeout(1000, { input, event: () => ticked.create() }),
        });
      },
    }),
});

function rowsOf(root: HTMLElement): string[] {
  return [...root.querySelectorAll("[data-step]")].map((each) => each.textContent?.trim() ?? "");
}

function open(text: string, options: { run: string; effectMode?: "real" }): HTMLElement {
  history.replaceState(null, "", "?");
  const root = document.createElement("div");
  document.body.append(root);
  mountDriven(root, {
    source: "test",
    text,
    ...options,
    targets: {
      timed: () => {
        const clock = VirtualClock();
        return { actor: timedMachine.create({ clock }), clock };
      },
      ticker: () => {
        const clock = VirtualClock();
        return { actor: ticker.create({ clock }), clock };
      },
    },
  });
  return root;
}

test("a recorded timeout plays on the page: time passes, then the timeout arrives", async () => {
  const inspected = await inspectModule(join(import.meta.dirname, "fixtures", "timed.ts"), {
    load: async () => ({ timed: timedMachine }),
    fuzz: false,
  });
  const root = open(serializeViz(vizDocument(inspected.machines)), { run: "times out" });
  expect(rowsOf(root).map((each) => each.replace(/\s+/g, " "))).toEqual([
    expect.stringContaining("Step 1 of 3: start: idle → waiting"),
    expect.stringContaining("Step 2 of 3: time passed 800 ms"),
    expect.stringContaining("Step 3 of 3: expired: waiting → error"),
  ]);
  expect(root.querySelector("[data-live-dropped]")).toBeNull();
});

test("a page that runs effects plays each tick once; a held page plays the recorded ones", () => {
  const tick = { kind: "advance" as const, ms: 1000 };
  const took = { kind: "event" as const, event: "ticked", payload: {} };
  const go = { kind: "event" as const, event: "start", payload: {} };
  const steps = [go, tick, took, tick, took];
  const { machine: shown } = inspect({
    machine: ticker,
    fuzz: false,
    tests: [{ name: "twice", steps }],
  });
  const text = serializeViz(vizDocument([shown]));
  const held = rowsOf(open(text, { run: "twice" }));
  expect(held).toHaveLength(5);
  expect(held[2]).toContain("ticked");
  expect(held[4]).toContain("ticked");
  const real = rowsOf(open(text, { run: "twice", effectMode: "real" }));
  expect(real).toHaveLength(3);
  expect(real[1]).toContain("ticker took ticked on its own: counting → counting");
  expect(real[2]).toContain("ticker took ticked on its own: counting → counting");
});

test("a recorded run the page cannot replay is shown as recorded", () => {
  const unknown = { kind: "event" as const, event: "nobody", payload: {} };
  const { machine: shown } = inspect({
    machine: ticker,
    fuzz: false,
    tests: [{ name: "odd", steps: [unknown] }],
  });
  const rows = rowsOf(open(serializeViz(vizDocument([shown])), { run: "odd", effectMode: "real" }));
  expect(rows.map((each) => each.includes("nobody"))).toEqual([true]);
});
