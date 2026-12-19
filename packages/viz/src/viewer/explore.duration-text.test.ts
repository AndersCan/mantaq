// @vitest-environment happy-dom
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import type { VizDriver, VizEdge, VizLiveState, VizMachine, VizState, VizStep } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { durationText } from "./explore.ts";
import { mountViewer } from "./embed.ts";
import { sendVia } from "./send-via.ts";

interface StateOptions {
  initial?: boolean;
  final?: boolean;
}

interface EdgeOptions {
  from: string;
  event: string;
  to: string;
}

interface LiveOptions {
  steps: VizStep[];
  timers: VizLiveState["timers"];
}

function state(id: string, options: StateOptions = {}): VizState {
  return {
    id,
    label: id,
    region: null,
    initial: options.initial ?? false,
    final: options.final ?? false,
    effects: [],
    coverage: null,
    tested: null,
    doc: null,
  };
}

function edge(options: EdgeOptions): VizEdge {
  return {
    id: `${options.from}-${options.event}-${options.to}`,
    from: options.from,
    event: options.event,
    to: options.to,
    kind: "transition",
    origin: "declared",
    emits: [],
    contexts: [],
    explanation: null,
    doc: null,
    coverage: null,
    tested: null,
  };
}

const machine: VizMachine = {
  id: "checkout",
  initial: "idle",
  regions: [],
  maps: [],
  actors: [],
  states: [state("idle", { initial: true }), state("paying"), state("error", { final: true })],
  events: [
    { id: "submit", internal: false, doc: null, payload: null },
    { id: "paymentTimeout", internal: true, doc: null, payload: null },
  ],
  outputs: [],
  partOutputs: {},
  partContext: {},
  context: null,
  edges: [
    edge({ from: "idle", event: "submit", to: "paying" }),
    edge({ from: "paying", event: "paymentTimeout", to: "error" }),
  ],
  runs: [],
  fuzz: null,
};

function live(current: string, options: LiveOptions): VizLiveState {
  return {
    state: current,
    steps: options.steps,
    last: null,
    after: [],
    timers: options.timers,
    context: null,
    payload: null,
    regions: {},
    children: [],
    effectMode: "real",
    waiting: [],
  };
}

/** A 15-minute timer: submit parks in `paying`, an advance past its deadline fires it. */
function driver(): VizDriver {
  const done: VizStep[] = [];
  function run(steps: VizStep[]): VizLiveState {
    let now = 0;
    let current = "idle";
    for (const step of steps) {
      if (step.kind === "advance") now += step.ms;
      else if (step.event === "submit" && current === "idle") current = "paying";
      if (current === "paying" && now >= 900000) current = "error";
    }
    const timers =
      current === "paying"
        ? [{ id: "t1", ms: 900000, deadline: 900000, eventName: "paymentTimeout" }]
        : [];
    return live(current, { steps, timers });
  }
  return {
    reset: () => {
      done.length = 0;
      return run([]);
    },
    step: (step: VizStep) => {
      done.push(step);
      return run([...done]);
    },
  };
}

describe("durationText", () => {
  test("a timer duration reads in the largest whole unit", () => {
    expect(durationText(900000)).toBe("15 min");
    expect(durationText(60000)).toBe("1 min");
    expect(durationText(5000)).toBe("5 s");
    expect(durationText(3600000)).toBe("1 h");
  });

  test("a whole number of days reads in days", () => {
    expect(durationText(86400000)).toBe("1 day");
    expect(durationText(172800000)).toBe("2 days");
  });

  test("a duration past a whole day but not a whole number of days reads in hours", () => {
    expect(durationText(90000000)).toBe("25 h");
  });

  test("a duration with no whole unit, or under a second, stays in milliseconds", () => {
    expect(durationText(800)).toBe("800 ms");
    expect(durationText(1500)).toBe("1500 ms");
    expect(durationText(0)).toBe("0 ms");
  });
});

describe("Step tab time passed", () => {
  test("a fired timer's advance step reads its duration in minutes", () => {
    const root = document.createElement("div");
    mountViewer(
      root,
      { schemaVersion: VIZ_SCHEMA_VERSION, machines: [machine] },
      { driver: driver() },
    );
    sendVia(root, "submit");
    root.querySelector<HTMLButtonElement>("[data-advance-timer]")?.click();
    expect(root.querySelector("[data-step='2'] [data-live-outcome]")?.textContent).toBe(
      "Step 2 of 2: time passed 15 min",
    );
  });
});
