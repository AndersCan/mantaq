// @vitest-environment happy-dom
import type { VizField, VizJson, VizLiveState, VizLiveStep, VizMachine } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { type ExploreContext, explorePanel, type ExploreParts } from "./explore.ts";
import { WATCH_NO_STEPS, WATCH_UNSHARED_CONTEXT } from "./watch-texts/texts.ts";

const NO_STEPS_TEXT =
  "No steps yet. Click an arrow on the board to send its event. Its ? opens Details, where you can change what it sends.";

function nothing<Value>(): Value {
  return JSON.parse("null");
}

function field(name: string): VizField {
  return {
    name,
    type: "number",
    optional: false,
    doc: null,
    input: "number",
    choices: [],
    sample: 0,
  };
}

const machine: VizMachine = {
  id: "watched",
  initial: "idle",
  regions: [],
  maps: [],
  actors: [],
  states: [
    {
      id: "idle",
      label: "idle",
      region: nothing(),
      initial: true,
      final: false,
      effects: [],
      coverage: nothing(),
      tested: nothing(),
      doc: nothing(),
    },
  ],
  events: [],
  outputs: [],
  partOutputs: {},
  partContext: {},
  context: [field("a")],
  edges: [],
  runs: [],
  fuzz: nothing(),
};

interface PanelOptions {
  /** The live context the page shares; `null` when it does not share it. */
  context: VizJson;
  /** Steps the page kept; unset outside a watch. */
  newest?: number;
  /** Why the followed child is gone, in a watch. */
  gone?: string;
  /** Unset: the Context tab shows the machine's own part; false: a part is open. */
  own?: boolean;
  /** Set: one step was taken, and these moved after it. */
  after?: VizLiveStep[];
}

function panel(options: PanelOptions): ExploreParts {
  const liveState: VizLiveState = {
    state: "idle",
    steps: options.after === undefined ? [] : [{ kind: "advance", ms: 0 }],
    last: nothing(),
    after: options.after ?? [],
    timers: [],
    context: options.context,
    payload: nothing(),
    regions: {},
    children: [],
    effectMode: "real",
    waiting: [],
  };
  const context: ExploreContext = {
    machine,
    rewind: () => undefined,
    live: {
      state: liveState,
      lasts: [],
      send: () => undefined,
      followedLook: "current",
      pick: () => undefined,
      newest: options.newest,
      gone: options.gone,
    },
    context:
      options.own === undefined ? undefined : { declared: machine.context, own: options.own },
  };
  return explorePanel(document, context);
}

function contextKind(parts: ExploreParts): string | undefined {
  return parts.context?.getAttribute("data-context") ?? undefined;
}

function emptyLine(parts: ExploreParts): string | undefined {
  return parts.step?.querySelector("[data-live-empty]")?.textContent ?? undefined;
}

describe("Step tab empty line", () => {
  test("outside a watch, an empty run says how to send a step", () => {
    expect(emptyLine(panel({ context: nothing() }))).toBe(NO_STEPS_TEXT);
  });

  test("a watch that kept no steps says no steps since the page connected", () => {
    expect(emptyLine(panel({ context: nothing(), newest: 0 }))).toBe(WATCH_NO_STEPS);
  });

  test("a watch that kept steps but has none taken shows no empty line", () => {
    expect(emptyLine(panel({ context: nothing(), newest: 2 }))).toBeUndefined();
  });
});

describe("Step tab followed child gone", () => {
  test("a gone followed child shows why it is no longer followed", () => {
    const parts = panel({ context: nothing(), newest: 1, gone: "lint is gone" });
    expect(parts.step?.querySelector("[data-followed-gone]")?.textContent).toBe("lint is gone");
  });

  test("no followed child gone shows no gone line", () => {
    const parts = panel({ context: nothing(), newest: 1 });
    expect(parts.step?.querySelector("[data-followed-gone]")).toBeNull();
  });
});

describe("Step tab controls", () => {
  test("outside a watch, Reset is offered beside Back", () => {
    const parts = panel({ context: nothing() });
    expect(parts.step?.querySelector('[data-explore-action="reset"]')).not.toBeNull();
    expect(parts.step?.querySelector('[data-explore-action="back"]')).not.toBeNull();
  });

  test("in a watch, Back is offered and Reset is not", () => {
    const parts = panel({ context: nothing(), newest: 0 });
    expect(parts.step?.querySelector('[data-explore-action="reset"]')).toBeNull();
    expect(parts.step?.querySelector('[data-explore-action="back"]')).not.toBeNull();
  });
});

describe("Context tab live values", () => {
  test("outside a watch, a shared context shows its live values", () => {
    const parts = panel({ context: { a: 1 } });
    expect(contextKind(parts)).toBe("live");
    expect(parts.context?.querySelector("[data-context-key='a']")?.textContent).toBe("1");
  });

  test("outside a watch, a null context still reads as the live context", () => {
    const parts = panel({ context: nothing() });
    expect(contextKind(parts)).toBe("live");
  });

  test("a part's open tab does not show the live context", () => {
    const parts = panel({ context: { a: 1 }, own: false });
    expect(contextKind(parts)).toBe("declared");
  });

  test("a watched app that shares its context shows the live values", () => {
    const parts = panel({ context: { a: 1 }, newest: 0 });
    expect(contextKind(parts)).toBe("live");
  });

  test("a watched app that does not share its context says so beside the declared fields", () => {
    const parts = panel({ context: nothing(), newest: 0 });
    expect(parts.context?.querySelector("[data-context='declared'] p.muted")?.textContent).toBe(
      WATCH_UNSHARED_CONTEXT,
    );
  });
});

describe("Step tab moves without a message", () => {
  const moved: VizLiveStep = {
    from: "idle",
    event: "approve",
    to: "idle",
    outcome: "stay",
    effects: [],
    sent: [],
    context: nothing(),
    error: nothing(),
  };

  function afterText(parts: ExploreParts): string | undefined {
    return parts.step?.querySelector("[data-live-after]")?.textContent ?? undefined;
  }

  test("outside a watch, a move nobody sent was taken on its own", () => {
    expect(afterText(panel({ context: nothing(), after: [moved] }))).toBe(
      "watched took approve on its own: stayed in idle",
    );
  });

  test("in a watch, a move's cause is not known, so it only says took", () => {
    expect(afterText(panel({ context: nothing(), newest: 1, after: [moved] }))).toBe(
      "watched took approve: stayed in idle",
    );
  });
});
