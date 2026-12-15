// @vitest-environment happy-dom
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import type { VizDriver, VizLiveState, VizMachine, VizState } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { mountViewer } from "./embed.ts";

function state(id: string, patch: Partial<VizState> = {}): VizState {
  return {
    id,
    label: id,
    region: null,
    initial: id === "idle",
    final: id === "error",
    effects: [],
    coverage: null,
    tested: null,
    doc: null,
    ...patch,
  };
}

const machine: VizMachine = {
  id: "checkout",
  initial: "idle",
  regions: [],
  maps: [],
  actors: [],
  states: [
    state("idle"),
    state("paying", {
      effects: [
        {
          name: "charge",
          sends: null,
          timeouts: [
            { event: "paymentTimeout", ms: 120000 },
            { event: "retry", ms: 800 },
          ],
        },
      ],
    }),
    state("error"),
  ],
  events: [
    { id: "submit", internal: false, doc: null, payload: null },
    { id: "paymentTimeout", internal: true, doc: null, payload: null },
    { id: "retry", internal: true, doc: null, payload: null },
  ],
  outputs: [],
  partOutputs: {},
  partContext: {},
  context: null,
  edges: [
    {
      id: "idle-submit-paying",
      from: "idle",
      event: "submit",
      to: "paying",
      kind: "transition",
      origin: "declared",
      emits: [],
      contexts: [],
      explanation: null,
      doc: null,
      coverage: null,
      tested: null,
    },
    {
      id: "paying-paymentTimeout-error",
      from: "paying",
      event: "paymentTimeout",
      to: "error",
      kind: "transition",
      origin: "declared",
      emits: [],
      contexts: [],
      explanation: null,
      doc: null,
      coverage: null,
      tested: null,
    },
    {
      id: "paying-retry-paying",
      from: "paying",
      event: "retry",
      to: "paying",
      kind: "transition",
      origin: "declared",
      emits: [],
      contexts: [],
      explanation: null,
      doc: null,
      coverage: null,
      tested: null,
    },
  ],
  runs: [],
  fuzz: null,
};

function live(overrides: Partial<VizLiveState>): VizLiveState {
  return {
    state: "paying",
    steps: [],
    last: null,
    after: [],
    timers: [],
    context: null,
    payload: null,
    regions: {},
    children: [],
    effectMode: "real",
    waiting: [],
    ...overrides,
  };
}

function fixedDriver(snapshot: VizLiveState): VizDriver {
  return {
    reset: () => snapshot,
    step: () => snapshot,
  };
}

function mount(snapshot: VizLiveState): HTMLElement {
  const root = document.createElement("div");
  mountViewer(
    root,
    { schemaVersion: VIZ_SCHEMA_VERSION, machines: [machine] },
    { driver: fixedDriver(snapshot) },
  );
  return root;
}

describe("Step tab timer advance button", () => {
  test("a 120000 ms timer's advance button reads its length in minutes", () => {
    const root = mount(
      live({ timers: [{ id: "t1", ms: 120000, deadline: 120000, eventName: "paymentTimeout" }] }),
    );
    expect(root.querySelector("[data-advance-timer='t1']")?.textContent).toBe(
      "advance 2 min → paymentTimeout",
    );
  });

  test("an 800 ms timer's advance button stays in milliseconds", () => {
    const root = mount(
      live({ timers: [{ id: "t2", ms: 800, deadline: 800, eventName: "retry" }] }),
    );
    expect(root.querySelector("[data-advance-timer='t2']")?.textContent).toBe(
      "advance 800 ms → retry",
    );
  });
});

describe("Step tab waiting effect label", () => {
  test("a timeout of 120000 ms reads its length in minutes", () => {
    const root = mount(live({ effectMode: "held", waiting: ["charge"] }));
    expect(root.querySelector("[data-waiting='charge']")?.textContent).toBe(
      "charge waits, not run on this page. Click its answer: paymentTimeout (after 2 min) or retry (after 800 ms).",
    );
  });

  test("a timeout of 800 ms stays in milliseconds", () => {
    const root = mount(live({ effectMode: "held", waiting: ["charge"] }));
    expect(root.querySelector("[data-waiting='charge']")?.textContent).toBe(
      "charge waits, not run on this page. Click its answer: paymentTimeout (after 2 min) or retry (after 800 ms).",
    );
  });
});
