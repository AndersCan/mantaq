// @vitest-environment happy-dom
import type { VizActorState, VizLiveStep, VizMachine, VizWatchMessage } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import { fakeConnection } from "./fake-connection.ts";
import { mountWatch } from "./mount-watch.ts";
import type { WatchNotice } from "./mount-watch.ts";

function pullMachine(id: string): VizMachine {
  return {
    ...machineOf({
      states: [
        stateOf("open", { initial: true }),
        stateOf("reviewing"),
        stateOf("merged", { final: true }),
      ],
      edges: [
        edgeOf("open", { event: "REVIEW", to: "reviewing" }),
        edgeOf("reviewing", { event: "MERGE", to: "merged" }),
      ],
    }),
    id,
  };
}

function open(...ids: string[]): VizWatchMessage {
  return {
    kind: "open",
    viz: { schemaVersion: VIZ_SCHEMA_VERSION, machines: ids.map(pullMachine) },
  };
}

function actorState(state: string): VizActorState {
  return { state, regions: {}, children: [], context: null, payload: null };
}

interface MoveOptions {
  event: string;
  target: string;
}

function moved(from: string, options: MoveOptions): VizLiveStep {
  return {
    from,
    event: options.event,
    to: options.target,
    outcome: "transition",
    effects: [],
    sent: [],
    context: null,
    error: null,
  };
}

interface NowOptions {
  state: string;
}

function now(machine: string, options: NowOptions): VizWatchMessage {
  return { kind: "step", machine, last: null, after: [], state: actorState(options.state) };
}

interface StepOptions {
  last: VizLiveStep;
}

function step(machine: string, options: StepOptions): VizWatchMessage {
  const { last } = options;
  return { kind: "step", machine, last, after: [], state: actorState(last.to) };
}

/** Local 14:02:11 on a fixed day. */
const CLOCK = new Date(2026, 11, 13, 14, 2, 11);

interface Mounted {
  root: HTMLElement;
  feed: (input: VizWatchMessage | WatchNotice) => void;
  stop: () => void;
  stopped: () => boolean;
}

function mounted(source = "/watch"): Mounted {
  const root = document.createElement("div");
  document.body.append(root);
  const fake = fakeConnection(source);
  const stop = mountWatch(root, { connection: fake.connection, now: () => CLOCK });
  return {
    root,
    feed: (input) => {
      fake.feed(input);
    },
    stop,
    stopped: () => fake.isStopped(),
  };
}

function statusOf(root: HTMLElement): string | undefined {
  const first = root.firstElementChild;
  return first?.hasAttribute("data-watch-status") === true ? (first.textContent ?? "") : undefined;
}

function rows(root: HTMLElement): string[] {
  return [...root.querySelectorAll("[data-step]")].map(
    (row) => row.getAttribute("data-step") ?? "",
  );
}

describe("mountWatch, one machine", () => {
  test("shows the steps the app took since the page connected, read only", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    feed(step("pull", { last: moved("open", { event: "REVIEW", target: "reviewing" }) }));
    const panel = root.querySelector(".panel");
    expect({
      rows: rows(root),
      current: root.querySelector(".explore")?.getAttribute("data-current"),
      ariaLive: panel?.getAttribute("aria-live"),
      arrowButtons: root.querySelectorAll('g.edge[role="button"]').length,
      sendForms: root.querySelectorAll("form").length,
    }).toEqual({
      rows: ["1"],
      current: "reviewing",
      ariaLive: "off",
      arrowButtons: 0,
      sendForms: 0,
    });
  });

  test("a step that comes while the reader is back leaves the reader there", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    feed(step("pull", { last: moved("open", { event: "REVIEW", target: "reviewing" }) }));
    root.querySelector<HTMLButtonElement>('[data-explore-action="back"]')?.click();
    feed(step("pull", { last: moved("reviewing", { event: "MERGE", target: "merged" }) }));
    expect({
      rows: rows(root),
      current: root.querySelector(".explore")?.getAttribute("data-current"),
    }).toEqual({ rows: [], current: "open" });
  });

  test("Back keeps to the same step after the page dropped its oldest steps", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    // Odd steps move to reviewing, even ones back to open.
    function take(count: number): void {
      for (let index = 0; index < count; index += 1) {
        const from = taken % 2 === 0 ? "open" : "reviewing";
        const target = taken % 2 === 0 ? "reviewing" : "open";
        feed(step("pull", { last: moved(from, { event: "MOVE", target }) }));
        taken += 1;
      }
    }
    let taken = 0;
    take(10);
    root.querySelector<HTMLButtonElement>('[data-explore-action="back"]')?.click();
    take(495);
    root.querySelector<HTMLButtonElement>('[data-explore-action="back"]')?.click();
    expect({
      rows: rows(root).length,
      current: root.querySelector(".explore")?.getAttribute("data-current"),
    }).toEqual({ rows: 3, current: "open" });
  });

  test("a click on an arrow sends nothing", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    root
      .querySelector('[data-edge-id="open-REVIEW-reviewing"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(rows(root)).toEqual([]);
  });

  test("the stop ends the connection", () => {
    const { feed, stop, stopped } = mounted();
    feed(open("pull"));
    stop();
    expect(stopped()).toBe(true);
  });
});

describe("mountWatch, before a machine's first message", () => {
  test("one machine shows its diagram at the open, and its steps once its state comes", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    const atOpen = {
      drawn: root.querySelectorAll('[data-edge-id="open-REVIEW-reviewing"]').length > 0,
      stepTab: root.querySelectorAll('[data-tab="step"]').length,
    };
    feed(now("pull", { state: "reviewing" }));
    expect({
      atOpen,
      current: root.querySelector(".explore")?.getAttribute("data-current"),
    }).toEqual({ atOpen: { drawn: true, stepTab: 0 }, current: "reviewing" });
  });

  test("several machines show the board at the open", () => {
    const { root, feed } = mounted();
    feed(open("pull", "deploy"));
    expect(root.querySelectorAll("g.part").length).toBe(2);
  });

  test("a step naming __proto__ as its machine is ignored", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    feed(step("__proto__", { last: moved("open", { event: "REVIEW", target: "reviewing" }) }));
    expect(rows(root)).toEqual([]);
  });
});

describe("mountWatch, several machines", () => {
  test("shows the flow board of the open's machines, with nothing said about order", () => {
    const { root, feed } = mounted();
    feed(open("pull", "deploy"));
    feed(now("pull", { state: "open" }));
    feed(now("deploy", { state: "open" }));
    const boxes = [...root.querySelectorAll("g.part")].map((box) => box.getAttribute("data-part"));
    expect({
      boxes: boxes.toSorted((left, right) => (left ?? "").localeCompare(right ?? "")),
      noOrder: root.textContent?.includes("no order yet"),
    }).toEqual({
      boxes: ["deploy", "pull"],
      noOrder: false,
    });
  });

  test("a box opens that machine's steps, and Flow goes back to the board", () => {
    const { root, feed } = mounted();
    feed(open("pull", "deploy"));
    feed(now("pull", { state: "open" }));
    feed(now("deploy", { state: "open" }));
    feed(step("deploy", { last: moved("open", { event: "REVIEW", target: "reviewing" }) }));
    root
      .querySelector('g.part[data-part="deploy"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const opened = {
      rows: rows(root),
      current: root.querySelector(".explore")?.getAttribute("data-current"),
    };
    root.querySelector<HTMLButtonElement>(".focus-path button")?.click();
    expect({ opened, board: root.querySelectorAll("g.part").length }).toEqual({
      opened: { rows: ["1"], current: "reviewing" },
      board: 2,
    });
  });
});

describe("mountWatch, status line", () => {
  test("before the open, the first line says what the page waits for", () => {
    const { root } = mounted();
    expect(statusOf(root)).toBe("Waiting for /watch to send its machines.");
  });

  test("a source is shown as text, never as markup", () => {
    const source = '<img src=x onerror="window.hacked=1">';
    const { root } = mounted(source);
    expect({ text: statusOf(root), images: root.querySelectorAll("img").length }).toEqual({
      text: `Waiting for ${source} to send its machines.`,
      images: 0,
    });
  });

  test("once the machines came there is no line", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    expect(statusOf(root)).toBe(undefined);
  });

  test("a loss names its time, and the reconnect stays on top of the new viewer", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    feed({ kind: "lost", retrying: true });
    const lost = statusOf(root);
    feed(open("pull"));
    feed(now("pull", { state: "reviewing" }));
    expect({ lost, reconnected: statusOf(root) }).toEqual({
      lost: "Lost /watch at 14:02:11; the browser keeps retrying. Nothing after 14:02:11 is shown.",
      reconnected: "Reconnected at 14:02:11; steps from before are not listed.",
    });
  });
});

describe("mountWatch, controls", () => {
  test("Back and Now move the reader; there is no Reset", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    feed(step("pull", { last: moved("open", { event: "REVIEW", target: "reviewing" }) }));
    root.querySelector<HTMLButtonElement>('[data-explore-action="back"]')?.click();
    const behind = root.querySelector("[data-watch-behind]")?.textContent;
    root.querySelector<HTMLButtonElement>('[data-explore-action="now"]')?.click();
    expect({
      behind,
      rows: rows(root),
      reset: root.querySelectorAll('[data-explore-action="reset"]').length,
    }).toEqual({ behind: "The app has moved on since this step.", rows: ["1"], reset: 0 });
  });
});

function teamMachine(): VizMachine {
  return {
    ...machineOf({
      states: [
        stateOf("working", { initial: true }),
        stateOf("checks.running", { initial: true }),
        stateOf("checks.done", { final: true }),
      ],
      edges: [edgeOf("checks.running", { event: "PASS", to: "checks.done" })],
      regions: ["checks"],
      maps: ["checks"],
    }),
    id: "team",
    context: [
      {
        name: "title",
        type: "string",
        optional: false,
        doc: null,
        input: "text",
        choices: [],
        sample: "",
      },
    ],
  };
}

interface ChildrenOptions {
  children: VizActorState["children"];
}

function team(options: ChildrenOptions): VizWatchMessage {
  return {
    kind: "step",
    machine: "team",
    last: null,
    after: [],
    state: { ...actorState("working"), children: options.children },
  };
}

function openTeam(): VizWatchMessage {
  return { kind: "open", viz: { schemaVersion: VIZ_SCHEMA_VERSION, machines: [teamMachine()] } };
}

interface TabTextOptions {
  id: string;
  /** A selector inside the tab's panel; unset: the whole panel. */
  within?: string;
}

/** Opens a panel tab and returns its panel's text: the given element's, when `within` names one. */
function tabText(root: HTMLElement, options: TabTextOptions): string | undefined {
  root.querySelector<HTMLElement>(`[data-tab="${options.id}"]`)?.click();
  const panel = root.querySelector(`[data-tab-panel="${options.id}"]`);
  const shown = options.within === undefined ? panel : panel?.querySelector(options.within);
  return shown?.textContent ?? undefined;
}

describe("mountWatch, texts", () => {
  test("an empty step list says steps appear as the app takes them", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    expect(root.querySelector("[data-live-empty]")?.textContent).toBe(
      "No steps since this page connected. Each step the app takes appears here.",
    );
  });

  test("Details with nothing selected point to states and the arrows' ?", () => {
    const { root, feed } = mounted();
    feed(open("pull"));
    feed(now("pull", { state: "open" }));
    expect(tabText(root, { id: "details" })).toBe(
      "Click a state, or an arrow's ?, to see it here.",
    );
  });

  test("a context the app does not share shows the declared fields, saying so", () => {
    const { root, feed } = mounted();
    feed(openTeam());
    feed(team({ children: [] }));
    expect(tabText(root, { id: "context", within: "p.muted" })).toBe(
      "The app does not share this machine's context; these are the fields it declares.",
    );
  });

  test("a followed child the app removed is named, with where it was last", () => {
    const { root, feed } = mounted();
    feed(openTeam());
    feed(team({ children: [{ map: "checks", key: "lint", state: "checks.running" }] }));
    root.querySelector<HTMLElement>('li.explore-child[data-child-key="lint"]')?.click();
    feed(team({ children: [] }));
    expect(root.querySelector("[data-followed-gone]")?.textContent).toBe(
      "lint, which you followed, is gone; it was last in running.",
    );
  });
});
