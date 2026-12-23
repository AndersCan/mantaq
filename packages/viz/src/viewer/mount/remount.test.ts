// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import type { VizDocument, VizMachine } from "../../schema.ts";
import { mountFlowBoard } from "../flow/board-mount.ts";
import { mountViewer } from "../viewer.ts";

/** An app of three machines, drawn as a board of boxes: a board is drawn again for each new width. */
const app: VizMachine = {
  ...machineOf({
    states: [
      stateOf("idle", { initial: true }),
      stateOf("stock.counting", { initial: true }),
      stateOf("till.open", { initial: true }),
    ],
    edges: [],
    regions: ["stock", "till"],
  }),
  id: "app",
  actors: ["stock", "till"],
};

const checkout: VizMachine = {
  ...machineOf({
    states: [stateOf("cart", { initial: true }), stateOf("paid", { final: true })],
    edges: [edgeOf("cart", { event: "pay", to: "paid" })],
    regions: [],
  }),
  id: "checkout",
};

function documentOf(...machines: VizMachine[]): VizDocument {
  return { schemaVersion: VIZ_SCHEMA_VERSION, machines };
}

function mountedRoot(): HTMLElement {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  return root;
}

/** The names of the boxes or states in the canvas. */
function drawnNames(root: HTMLElement): string[] {
  const shown = root.querySelectorAll(".canvas [data-part], .canvas [data-node-id]");
  return [...shown].map(
    (each) => each.getAttribute("data-part") ?? each.getAttribute("data-node-id") ?? "",
  );
}

let width = 900;

beforeEach(() => {
  width = 900;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a second mount on the same root", () => {
  test("a new width draws the machine mounted last, not the one before", () => {
    const root = mountedRoot();
    mountViewer(root, documentOf(app));
    mountViewer(root, documentOf(checkout));
    const before = drawnNames(root);
    width = 400;
    window.dispatchEvent(new Event("resize"));
    expect({ before, after: drawnNames(root) }).toEqual({
      before: ["cart", "paid"],
      after: ["cart", "paid"],
    });
  });

  test("Escape on the flow board leaves the board, not a machine opened before it", () => {
    const root = mountedRoot();
    mountViewer(root, documentOf(app), { focus: ["till"] });
    mountFlowBoard(root, { viz: documentOf(app, checkout), open: () => undefined });
    const before = drawnNames(root);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect({ before, after: drawnNames(root) }).toEqual({
      before: ["app", "checkout"],
      after: ["app", "checkout"],
    });
  });
});
