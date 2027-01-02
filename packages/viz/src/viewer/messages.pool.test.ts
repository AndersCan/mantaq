import type { VizFuzzMessage, VizMachine } from "../schema.ts";
import { messagesOf, placeMachine } from "./layout.ts";
import { overlapsOf } from "./overlaps.ts";
import { readFileSync } from "node:fs";
import { expect, test } from "vite-plus/test";

const team: VizMachine = JSON.parse(
  readFileSync(new URL("./reference/team-inbox.json", import.meta.url), "utf8"),
);

const ASSIGNED = "team.ITEMS_ASSIGNED";
const FAILED = "team.ITEMS_FAILED";
const FINISHED = "team.ITEMS_FINISHED";

const messages: VizFuzzMessage[] = [
  { from: "workWaiting", event: ASSIGNED, to: "workers.free" },
  { from: "workers.free", event: FAILED, to: "workWaiting" },
  { from: "workers.free", event: FAILED, to: "workersBusy" },
  { from: "workers.free", event: FINISHED, to: "workWaiting" },
  { from: "workers.free", event: FINISHED, to: "workersBusy" },
  { from: "workersBusy", event: ASSIGNED, to: "workers.free" },
];

const EMPTY_FUZZ = {
  seed: 0,
  iterations: 0,
  corpus: [],
  errors: [],
  failedExpectations: [],
  expectations: [],
  messages: [],
};

const pool: VizMachine = {
  ...team,
  fuzz: { ...EMPTY_FUZZ, messages },
};

const layout = placeMachine(pool);

test("the pool's handoff lines do not overlap anything", () => {
  expect(overlapsOf(layout)).toEqual([]);
});

test("each handoff line names the events recorded on it, in document order", () => {
  const lines = layout.messages;
  expect(lines).toHaveLength(4);
  const from = lines.filter((line) => line.from === "workers.free");
  expect(from.map((line) => line.events)).toEqual([
    [FAILED, FINISHED],
    [FAILED, FINISHED],
  ]);
  const into = lines.filter((line) => line.to === "workers.free");
  expect(into.map((line) => line.events)).toEqual([[ASSIGNED], [ASSIGNED]]);
});

test("the workers box stays above the canvas's lower edge at 1400x900", () => {
  const workers = layout.regions.find((region) => region.region === "workers");
  expect(workers).toBeDefined();
  // x/y are the centre of the box, so its bottom edge is y + height / 2.
  expect((workers?.y ?? 0) + (workers?.height ?? 0) / 2).toBeLessThan(743);
});

test("the free worker sits left of the busy one", () => {
  const free = layout.nodes.find((node) => node.id === "workers.free");
  const busy = layout.nodes.find((node) => node.id === "workersBusy");
  expect(free).toBeDefined();
  expect(busy).toBeDefined();
  expect(free?.x ?? 0).toBeLessThan(busy?.x ?? 0);
});

test("the pool's lines are the ones messagesOf finds", () => {
  expect(messagesOf(pool)).toHaveLength(4);
});

test("an event recorded twice on one line is named once", () => {
  const fuzz = pool.fuzz ?? { ...EMPTY_FUZZ };
  const twice: VizMachine = {
    ...pool,
    fuzz: {
      ...fuzz,
      messages: [
        { from: "workers.free", event: FAILED, to: "workWaiting" },
        { from: "workers.free", event: FAILED, to: "workWaiting" },
      ],
    },
  };
  const [line] = placeMachine(twice).messages;
  expect(line?.events).toEqual([FAILED]);
});

interface Spot {
  x: number;
  y: number;
}

interface DistanceOptions {
  to: Spot | undefined;
}

function distanceTo(from: Spot | undefined, options: DistanceOptions): number {
  return Math.hypot((from?.x ?? 0) - (options.to?.x ?? 0), (from?.y ?? 0) - (options.to?.y ?? 0));
}

test("a handoff line's points run from the sender to the receiver", () => {
  const into = layout.messages.find((line) => line.to === "workers.free");
  const sender = layout.nodes.find((node) => node.id === into?.from);
  const receiver = layout.nodes.find((node) => node.id === "workers.free");
  const [start] = into?.points ?? [];
  expect(start).toBeDefined();
  expect(distanceTo(start, { to: sender })).toBeLessThan(distanceTo(start, { to: receiver }));
});
