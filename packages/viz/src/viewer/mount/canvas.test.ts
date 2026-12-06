// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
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
