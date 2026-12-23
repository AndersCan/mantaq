// @vitest-environment happy-dom
import type { VizActorState, VizLiveStep, VizMachine, VizWatchMessage } from "../../schema.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { watchScreen } from "./watch-screen.ts";

function machine(id: string): VizMachine {
  return {
    ...machineOf({
      states: [stateOf("open", { initial: true }), stateOf("reviewing")],
      edges: [edgeOf("open", { event: "REVIEW", to: "reviewing" })],
    }),
    id,
  };
}

function open(...ids: string[]): VizWatchMessage {
  return { kind: "open", viz: { schemaVersion: VIZ_SCHEMA_VERSION, machines: ids.map(machine) } };
}

function actorState(state: string): VizActorState {
  return { state, regions: {}, children: [], context: null, payload: null };
}

function firstStep(id: string): VizWatchMessage {
  return { kind: "step", machine: id, last: null, after: [], state: actorState("open") };
}

function laterStep(id: string): VizWatchMessage {
  const last: VizLiveStep = {
    from: "open",
    event: "REVIEW",
    to: "reviewing",
    outcome: "transition",
    effects: [],
    sent: [],
    context: null,
    error: null,
  };
  return { kind: "step", machine: id, last, after: [], state: actorState("reviewing") };
}

function rootElement(): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  return root;
}

interface Broken {
  broken: boolean;
}

function brokenRoot(state: Broken): HTMLElement {
  const root = rootElement();
  Object.defineProperty(root, "ownerDocument", {
    get: () => {
      if (state.broken) {
        throw new Error("broken root");
      }
      return document;
    },
  });
  return root;
}

function screen(root: HTMLElement): { send: (message: VizWatchMessage) => void; log: string[] } {
  const log: string[] = [];
  const send = watchScreen(root, {
    mounted: () => {
      log.push("mounted");
    },
    failed: (failure) => {
      log.push(`failed ${failure.machine}: ${failure.message}`);
    },
  });
  return { send, log };
}

interface ClickBoxOptions {
  name: string;
}

/** The board box named `options.name`, clicked the way a reader does. */
function clickBox(root: HTMLElement, options: ClickBoxOptions): void {
  const box = root.querySelector(`g.part[data-part="${options.name}"]`);
  if (box === null) {
    throw new Error(`no box ${options.name}`);
  }
  box.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

function flowCrumbFinder(root: HTMLElement): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>("button, a, [role=button]")].find(
    (element) => element.textContent === "Flow",
  );
}

/** The texts of the flow crumbs in the viewer, empty when none is shown. */
function flowCrumbs(root: HTMLElement): string[] {
  return flowCrumbFinder(root) === undefined ? [] : ["Flow"];
}

/** The "Flow" crumb of a viewer opened from the board. */
function clickFlow(root: HTMLElement): void {
  const crumb = flowCrumbFinder(root);
  if (crumb === undefined) {
    throw new Error("no Flow crumb");
  }
  crumb.click();
}

describe("watchScreen", () => {
  test("a single machine's viewer has no flow path", () => {
    const root = rootElement();
    const { send } = screen(root);
    send(open("a"));
    expect(flowCrumbs(root)).toEqual([]);
  });

  test("a machine opened from the board shows the flow path", () => {
    const root = rootElement();
    const { send, log } = screen(root);
    send(open("a", "b"));
    clickBox(root, { name: "a" });
    expect(flowCrumbs(root)).toEqual(["Flow"]);
    expect(log).toEqual(["mounted", "mounted"]);
  });

  test("the Flow crumb of a board-opened machine mounts the board again", () => {
    const root = rootElement();
    const { send, log } = screen(root);
    send(open("a", "b"));
    clickBox(root, { name: "a" });
    clickFlow(root);
    expect(root.querySelectorAll("g.part")).toHaveLength(2);
    expect(log).toEqual(["mounted", "mounted", "mounted"]);
  });

  test("the Flow crumb focuses the box of the machine just left", () => {
    const root = rootElement();
    const { send } = screen(root);
    send(open("a", "b"));
    clickBox(root, { name: "a" });
    clickFlow(root);
    expect(root.ownerDocument.activeElement?.getAttribute("data-part")).toBe("a");
  });

  test("an open after a machine's viewer showed reopens that machine when the document has it", () => {
    const root = rootElement();
    const { send, log } = screen(root);
    send(open("a", "b"));
    clickBox(root, { name: "a" });
    send(open("a", "b"));
    expect(flowCrumbs(root)).toEqual(["Flow"]);
    expect(log).toEqual(["mounted", "mounted", "mounted"]);
  });

  test("an open after a machine's viewer showed falls back to the board without that machine", () => {
    const root = rootElement();
    const { send, log } = screen(root);
    send(open("a", "b"));
    clickBox(root, { name: "a" });
    send(open("b", "c"));
    expect(root.querySelectorAll("g.part")).toHaveLength(2);
    expect(log).toEqual(["mounted", "mounted", "mounted"]);
  });

  test("a later step after the first one moves the viewer's walk", () => {
    const root = rootElement();
    const { send } = screen(root);
    send(open("a"));
    send(firstStep("a"));
    // Each drawing gives its own arrowhead a number; what is compared is the walk.
    const drawn = (): string => root.innerHTML.replaceAll(/viz-arrow-\d+/g, "viz-arrow");
    const before = drawn();
    send(laterStep("a"));
    expect(drawn()).not.toBe(before);
  });

  test("a later step of a machine whose mount threw mounts it again with its driver", () => {
    const state: Broken = { broken: false };
    const root = brokenRoot(state);
    const { send, log } = screen(root);
    send(open("a"));
    state.broken = true;
    send(firstStep("a"));
    state.broken = false;
    send(laterStep("a"));
    expect(log).toEqual(["mounted", "failed a: broken root", "mounted", "mounted"]);
  });

  test("a later step of a machine whose mount did not throw mounts nothing", () => {
    const root = rootElement();
    const { send, log } = screen(root);
    send(open("a"));
    send(firstStep("a"));
    send(laterStep("a"));
    expect(log).toEqual(["mounted", "mounted"]);
  });
});
