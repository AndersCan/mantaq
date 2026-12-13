// @vitest-environment happy-dom
import { beforeEach, describe, expect, test } from "vite-plus/test";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import type { VizDriver, VizLiveState, VizMachine, VizState, VizStep } from "../schema.ts";
import { mountViewer } from "./viewer.ts";
import { WATCH_DETAILS_HINT } from "./watch-texts/texts.ts";

const BOARD_HINT = "Click a machine to see its states.";
const DIAGRAM_HINT = "Click a state or an arrow in the diagram.";

interface StateOptions {
  initial?: boolean;
}

function stateNamed(id: string, options: StateOptions): VizState {
  return {
    id,
    label: id,
    region: null,
    initial: options.initial ?? false,
    final: false,
    effects: [],
    coverage: null,
    tested: null,
    doc: null,
  };
}

interface MachineOptions {
  actors: string[];
}

function machineWith(options: MachineOptions): VizMachine {
  return {
    id: "kitchen",
    initial: "cooking",
    regions: [],
    maps: [],
    actors: options.actors,
    states: [stateNamed("cooking", { initial: true }), stateNamed("resting", {})],
    events: [],
    outputs: [],
    partOutputs: {},
    partContext: {},
    context: null,
    edges: [],
    runs: [],
    fuzz: null,
  };
}

interface LiveOptions {
  steps: VizStep[];
}

function liveWith(options: LiveOptions): VizLiveState {
  return {
    state: "cooking",
    regions: {},
    children: [],
    steps: [...options.steps],
    last: null,
    after: [],
    timers: [],
    context: null,
    payload: null,
    effectMode: "real",
    waiting: [],
  };
}

interface WatchedDriver {
  driver: VizDriver;
  changes: Array<(state: VizLiveState) => void>;
}

interface WatchedOptions {
  steps: VizStep[];
}

/** A driver for a run the app reports (`watched`); `changes` holds the listener the viewer set. */
function watchedDriver(options: WatchedOptions): WatchedDriver {
  const changes: Array<(state: VizLiveState) => void> = [];
  const driver: VizDriver = {
    reset: () => liveWith({ steps: options.steps }),
    step: () => liveWith({ steps: options.steps }),
    listen: (onChange) => {
      changes.push(onChange);
    },
    watched: () => options.steps,
  };
  return { driver, changes };
}

interface MountOptions {
  machine: VizMachine;
  driver?: VizDriver;
}

function mountWith(options: MountOptions): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  mountViewer(
    root,
    { schemaVersion: VIZ_SCHEMA_VERSION, machines: [options.machine] },
    { driver: options.driver },
  );
  return root;
}

function panelOf(root: HTMLElement): HTMLElement | undefined {
  return root.querySelector<HTMLElement>("aside.panel") ?? undefined;
}

function hintOf(root: HTMLElement): string | undefined {
  return (
    panelOf(root)?.querySelector('[data-tab-panel="details"] p.muted')?.textContent ?? undefined
  );
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe("the Details hint", () => {
  test("a plain diagram shows the panel's own hint", () => {
    const root = mountWith({ machine: machineWith({ actors: [] }) });
    expect(hintOf(root)).toBe(DIAGRAM_HINT);
  });

  test("a watched diagram shows the watch hint", () => {
    const { driver } = watchedDriver({ steps: [] });
    const root = mountWith({ machine: machineWith({ actors: [] }), driver });
    expect(hintOf(root)).toBe(WATCH_DETAILS_HINT);
  });

  test("a plain board names its machines", () => {
    const root = mountWith({ machine: machineWith({ actors: ["waiter", "cook"] }) });
    expect(hintOf(root)).toBe(BOARD_HINT);
  });

  test("a watched board still names its machines rather than the watch hint", () => {
    const { driver } = watchedDriver({ steps: [] });
    const root = mountWith({ machine: machineWith({ actors: ["waiter", "cook"] }), driver });
    expect(hintOf(root)).toBe(BOARD_HINT);
  });
});

describe("the panel's live region", () => {
  test("a plain panel is polite", () => {
    const root = mountWith({ machine: machineWith({ actors: [] }) });
    expect(panelOf(root)?.getAttribute("aria-live")).toBe("polite");
  });

  test("a watched panel is off, so a screen reader does not re-read it on each step", () => {
    const { driver } = watchedDriver({ steps: [] });
    const root = mountWith({ machine: machineWith({ actors: [] }), driver });
    expect(panelOf(root)?.getAttribute("aria-live")).toBe("off");
  });
});

describe("a watched step's redraw", () => {
  test("keeps the focused Back button in the panel when a step arrives", () => {
    const steps: VizStep[] = [{ kind: "advance", ms: 1 }];
    const { driver, changes } = watchedDriver({ steps });
    const root = mountWith({ machine: machineWith({ actors: [] }), driver });
    const back = panelOf(root)?.querySelector<HTMLElement>('[data-explore-action="back"]');
    back?.focus();
    steps.push({ kind: "advance", ms: 1 });
    const [onChange] = changes;
    onChange?.(liveWith({ steps }));
    expect(document.activeElement?.getAttribute("data-explore-action")).toBe("back");
  });
});
