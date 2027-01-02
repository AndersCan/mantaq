// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { VizMachine } from "../schema.ts";
import { renderGraph } from "./graph.ts";
import { expect, test } from "vite-plus/test";

const team: VizMachine = JSON.parse(
  readFileSync(join(import.meta.dirname, "reference", "team-inbox.json"), "utf8"),
);

const FAILED = "team.ITEMS_FAILED";
const FINISHED = "team.ITEMS_FINISHED";

const pool: VizMachine = {
  ...team,
  fuzz: {
    seed: 0,
    iterations: 0,
    corpus: [],
    errors: [],
    failedExpectations: [],
    expectations: [],
    messages: [
      { from: "workers.free", event: FAILED, to: "workWaiting" },
      { from: "workers.free", event: FINISHED, to: "workWaiting" },
    ],
  },
};

test("a handoff line's label names its events in its aria-label", () => {
  const graph = renderGraph(document, pool, { select: () => undefined });
  const line = graph.querySelector('g.message[data-message-from="workers.free"]');
  expect(line?.getAttribute("aria-label")).toBe(
    `Handoff: workers.free to workWaiting on ${FAILED}, ${FINISHED}`,
  );
});

test("a two-event label stacks its events one line apart, centred on the line's label", () => {
  const graph = renderGraph(document, pool, { select: () => undefined });
  const line = graph.querySelector('g.message[data-message-from="workers.free"]');
  const tspans = [...(line?.querySelectorAll("text tspan") ?? [])];
  expect(tspans.map((tspan) => tspan.textContent)).toEqual([FAILED, FINISHED]);
  const [first, second] = tspans.map((tspan) => Number(tspan.getAttribute("y")));
  expect((second ?? 0) - (first ?? 0)).toBe(16);
  const text = line?.querySelector("text");
  const centre = ((first ?? 0) + (second ?? 0)) / 2;
  expect(centre).toBe(Number(text?.querySelector("tspan")?.getAttribute("y")) + 8);
});
