// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { machineOf, stateOf } from "../groups/shop-machines.ts";
import { partName, partsOf } from "../parts.ts";
import { canvasOf } from "./canvas.ts";
import type { Focus } from "./focus.ts";
import { initialView } from "./view-state.ts";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { VizMachine } from "../../schema.ts";

const whole: VizMachine = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "reference", "justus-whole-app.json"), "utf8"),
);

test("a board focus draws one box per machine of the board, not the graph", () => {
  const doc = document;
  const root = doc.createElement("div");
  const canvas = doc.createElement("div");
  canvas.className = "canvas";
  root.append(canvas);
  doc.body.append(root);
  const focus: Focus = {
    steps: [],
    canvas: "board",
    machine: whole,
    drawn: whole,
    part: undefined,
    groupNode: undefined,
    crumbs: [],
  };
  const drawn = canvasOf({
    doc,
    root,
    view: initialView({}, { events: [] }),
    focus: () => focus,
    callbacks: () => {
      throw new Error("a board draws no graph callbacks");
    },
    moved: () => {},
    afterSwap: () => {},
    mark: () => {},
    choose: () => {},
  }).drawn();
  const [board] = drawn;
  if (!(board instanceof Element)) throw new Error("a board focus draws an element");
  expect(board.querySelectorAll("g.part").length).toBe(partsOf(whole).length);
});

test("a click on a board box opens that part by its part key, not its box name", () => {
  const doc = document;
  const root = doc.createElement("div");
  const canvas = doc.createElement("div");
  canvas.className = "canvas";
  root.append(canvas);
  doc.body.append(root);
  const focus: Focus = {
    steps: [],
    canvas: "board",
    machine: whole,
    drawn: whole,
    part: undefined,
    groupNode: undefined,
    crumbs: [],
  };
  const view = initialView({}, { events: [] });
  const [board] = canvasOf({
    doc,
    root,
    view,
    focus: () => focus,
    callbacks: () => {
      throw new Error("a board draws no graph callbacks");
    },
    moved: () => {},
    afterSwap: () => {},
    mark: () => {},
    choose: () => {},
  }).drawn();
  if (!(board instanceof Element)) throw new Error("a board focus draws an element");
  const part = partsOf(whole).find((key) => partName(whole, key) !== key);
  if (part === undefined) {
    throw new Error("the fixture has a part whose box name differs from its key");
  }
  const box = [...board.querySelectorAll<SVGGElement>("g.part")].find(
    (group) => group.getAttribute("data-part") === part,
  );
  if (box === undefined) throw new Error(`no box for part ${part}`);
  box.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(view.focus).toEqual([{ kind: "part", part, name: partName(whole, part) }]);
});

test("opened from a flow board, the trail starts at Flow and the machine crumb is current", () => {
  const doc = document;
  const root = doc.createElement("div");
  const bar = doc.createElement("div");
  bar.className = "viz-bar";
  const canvas = doc.createElement("div");
  canvas.className = "canvas";
  root.append(bar, canvas);
  doc.body.append(root);
  const machine: VizMachine = {
    ...machineOf({ states: [stateOf("idle", { initial: true })], edges: [] }),
    id: "payment",
  };
  const focus: Focus = {
    steps: [],
    canvas: "graph",
    machine,
    drawn: machine,
    part: undefined,
    groupNode: undefined,
    crumbs: [{ label: "payment", keep: 0 }],
  };
  let backs = 0;
  const mounted = canvasOf({
    doc,
    root,
    view: initialView({}, { events: [] }),
    focus: () => focus,
    callbacks: () => {
      throw new Error("not drawn in this test");
    },
    moved: () => {},
    afterSwap: () => {},
    mark: () => {},
    choose: () => {},
    flow: { order: 2, back: () => (backs += 1) },
  });
  mounted.framed();
  const crumbItems = [...root.querySelectorAll(".focus-path li")];
  const flowButton = root.querySelector<HTMLButtonElement>(".focus-path button");
  flowButton?.click();
  expect({
    labels: crumbItems.map((crumb) => crumb.textContent),
    current: root.querySelector('.focus-path [aria-current="location"]')?.textContent,
    backs,
  }).toEqual({ labels: ["Flow", "2 payment"], current: "2 payment", backs: 1 });
});

test("without flow and with no steps, the bar has no path", () => {
  const doc = document;
  const root = doc.createElement("div");
  const bar = doc.createElement("div");
  bar.className = "viz-bar";
  const canvas = doc.createElement("div");
  canvas.className = "canvas";
  root.append(bar, canvas);
  doc.body.append(root);
  const machine: VizMachine = {
    ...machineOf({ states: [stateOf("idle", { initial: true })], edges: [] }),
    id: "payment",
  };
  const focus: Focus = {
    steps: [],
    canvas: "graph",
    machine,
    drawn: machine,
    part: undefined,
    groupNode: undefined,
    crumbs: [{ label: "payment", keep: 0 }],
  };
  canvasOf({
    doc,
    root,
    view: initialView({}, { events: [] }),
    focus: () => focus,
    callbacks: () => {
      throw new Error("not drawn in this test");
    },
    moved: () => {},
    afterSwap: () => {},
    mark: () => {},
    choose: () => {},
  }).framed();
  expect(root.querySelector(".focus-path")).toBeNull();
});

test("a click on a crumb without flow clears the steps past the clicked crumb", () => {
  const doc = document;
  const root = doc.createElement("div");
  const bar = doc.createElement("div");
  bar.className = "viz-bar";
  const canvas = doc.createElement("div");
  canvas.className = "canvas";
  root.append(bar, canvas);
  doc.body.append(root);
  const part = partsOf(whole).find((key) => partName(whole, key) !== key);
  if (part === undefined) {
    throw new Error("the fixture has a part whose box name differs from its key");
  }
  const step = { kind: "part", part, name: partName(whole, part) } as const;
  const focus: Focus = {
    steps: [step],
    canvas: "board",
    machine: whole,
    drawn: whole,
    part,
    groupNode: undefined,
    crumbs: [
      { label: whole.id, keep: 0 },
      { label: step.name, keep: 1 },
    ],
  };
  const view = initialView({}, { events: [] });
  view.focus = [step];
  canvasOf({
    doc,
    root,
    view,
    focus: () => ({ ...focus, steps: view.focus }),
    callbacks: () => {
      throw new Error("a crumb click draws no graph callbacks");
    },
    moved: () => {},
    afterSwap: () => {},
    mark: () => {},
    choose: () => {},
  }).framed();
  root.querySelector<HTMLButtonElement>(".focus-path button")?.click();
  expect(view.focus).toEqual([]);
});
