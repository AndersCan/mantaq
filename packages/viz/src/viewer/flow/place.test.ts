import { BOARD_PX_PER_UNIT, renderBoard } from "../graph.ts";
import { expect, test } from "vite-plus/test";
import type { VizFuzzMessage, VizMachine } from "../../schema.ts";
import { flowOfBoard, flowOrder } from "./flow.ts";
import type { Flow, FlowOrder } from "./flow.ts";
import { placeFlow } from "./place.ts";
import type { FlowArrow, FlowBox, FlowLayout } from "./place.ts";
import { textWidth } from "../layout.ts";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";

const EDGE = 0.5;
const CANVAS_632 = 632 / BOARD_PX_PER_UNIT;
const CANVAS_1280 = 1280 / BOARD_PX_PER_UNIT;

function orderOf(flow: Flow): FlowOrder {
  return flowOrder(flow);
}

const checkout = orderOf({
  machines: ["cart", "payment", "packing", "shipping"],
  handoffs: [
    { from: "cart", to: "payment", event: "checkedOut" },
    { from: "payment", to: "packing", event: "paid" },
    { from: "packing", to: "shipping", event: "packed" },
    { from: "payment", to: "cart", event: "declined" },
  ],
});

/** Ten long machines in a chain, with two hand-backs: station 4 retries station 2, station 8 back to 4. */
function chainOfTen(): FlowOrder {
  const names = Array.from({ length: 10 }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return `station-${number}-line-workflow`;
  });
  const handoffs = [];
  for (let index = 0; index < names.length - 1; index++) {
    handoffs.push({ from: names[index], to: names[index + 1], event: "next" });
  }
  handoffs.push({ from: names[3], to: names[1], event: "retry" });
  handoffs.push({ from: names[7], to: names[3], event: "again" });
  return orderOf({ machines: names, handoffs });
}

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Segment {
  from: { x: number; y: number };
  to: { x: number; y: number };
}

function rectOf(box: FlowBox): Rect {
  return {
    left: box.x - box.width / 2,
    right: box.x + box.width / 2,
    top: box.y - box.height / 2,
    bottom: box.y + box.height / 2,
  };
}

function overlaps(first: Rect, second: Rect): boolean {
  const beside = first.left < second.right - EDGE && second.left < first.right - EDGE;
  const stacked = first.top < second.bottom - EDGE && second.top < first.bottom - EDGE;
  return beside && stacked;
}

/** An axis-aligned segment that passes through the inside of the box, not along its edge. */
function crosses(box: Rect, segment: Segment): boolean {
  const left = Math.min(segment.from.x, segment.to.x);
  const right = Math.max(segment.from.x, segment.to.x);
  const top = Math.min(segment.from.y, segment.to.y);
  const bottom = Math.max(segment.from.y, segment.to.y);
  const beside = left < box.right - EDGE && right > box.left + EDGE;
  const stacked = top < box.bottom - EDGE && bottom > box.top + EDGE;
  return beside && stacked;
}

function crossingsOf(layout: FlowLayout, arrow: FlowArrow): number {
  let count = 0;
  for (const box of layout.boxes) {
    for (let index = 1; index < arrow.points.length; index++) {
      const start = arrow.points[index - 1];
      const end = arrow.points[index];
      if (crosses(rectOf(box), { from: start, to: end })) count++;
    }
  }
  return count;
}

/** Every layout promise that holds for any flow: boxes apart, arrows around boxes, labels apart. */
function expectClear(layout: FlowLayout): void {
  for (const [index, box] of layout.boxes.entries()) {
    for (const other of layout.boxes.slice(index + 1)) {
      expect(overlaps(rectOf(box), rectOf(other))).toBe(false);
    }
  }
  for (const arrow of layout.arrows) expect(crossingsOf(layout, arrow)).toBe(0);

  const reading = [...layout.boxes].sort(
    (first, second) => first.y - second.y || first.x - second.x,
  );
  const rank = new Map<string, number>();
  for (const [index, box] of reading.entries()) rank.set(box.name, index);
  for (const arrow of layout.arrows) {
    if (arrow.back) continue;
    const sourceRank = rank.get(arrow.handoff.from) ?? -1;
    const targetRank = rank.get(arrow.handoff.to) ?? -1;
    expect(sourceRank).toBeLessThan(targetRank);
  }

  for (const [index, arrow] of layout.arrows.entries()) {
    for (const other of layout.arrows.slice(index + 1)) {
      const halfWidth = textWidth(arrow.text) / 2;
      const otherHalf = textWidth(other.text) / 2;
      const beside =
        arrow.label.x - halfWidth < other.label.x + otherHalf &&
        other.label.x - otherHalf < arrow.label.x + halfWidth;
      const stacked = Math.abs(arrow.label.y - other.label.y) < 10;
      expect(beside && stacked).toBe(false);
    }
  }
}

/** The number of boxes in each row, top to bottom. */
function rowsOf(layout: FlowLayout): number[] {
  const tops = [...new Set(layout.boxes.map((box) => box.y))].sort(
    (first, second) => first - second,
  );
  return tops.map((top) => layout.boxes.filter((box) => box.y === top).length);
}

test("the checkout flow wraps into two rows of two at 632 px, numbered, with the decline dashed", () => {
  const layout = placeFlow(checkout, { width: CANVAS_632 });
  expectClear(layout);
  expect({
    rows: rowsOf(layout),
    boxes: layout.boxes.map((box) => [box.text, box.order]),
    arrows: layout.arrows.map((arrow) => [arrow.text, arrow.back]),
  }).toEqual({
    rows: [2, 2],
    boxes: [
      ["1 cart", 1],
      ["2 payment", 2],
      ["3 packing", 3],
      ["4 shipping", 4],
    ],
    arrows: [
      ["checkedOut", false],
      ["paid", false],
      ["packed", false],
      ["back to 1: declined", true],
    ],
  });
});

test("ten long machines wrap into rows of 3, 3, 2 and 2 at 632 px, and stay clear", () => {
  const layout = placeFlow(chainOfTen(), { width: CANVAS_632 });
  expectClear(layout);
  expect(rowsOf(layout)).toEqual([3, 3, 2, 2]);
  const first = layout.boxes.find((box) => box.order === 1);
  const minLeft = Math.min(...layout.boxes.map((box) => box.x - box.width / 2));
  const minTop = Math.min(...layout.boxes.map((box) => box.y - box.height / 2));
  expect(first ? [first.x - first.width / 2, first.y - first.height / 2] : []).toEqual([
    minLeft,
    minTop,
  ]);
});

test("the same ten machines at 1280 px wrap into two rows of five and stay clear", () => {
  const layout = placeFlow(chainOfTen(), { width: CANVAS_1280 });
  expectClear(layout);
  expect(rowsOf(layout)).toEqual([5, 5]);
});

test("a branch and a join number in document order and stay clear", () => {
  const branch = orderOf({
    machines: ["a", "b", "c", "d"],
    handoffs: [
      { from: "a", to: "b", event: "left" },
      { from: "a", to: "c", event: "right" },
      { from: "b", to: "d", event: "join" },
      { from: "c", to: "d", event: "join" },
    ],
  });
  const layout = placeFlow(branch, { width: CANVAS_632 });
  expectClear(layout);
  expect(layout.boxes.map((box) => [box.text, box.order])).toEqual([
    ["1 a", 1],
    ["2 b", 2],
    ["3 c", 3],
    ["4 d", 4],
  ]);
});

test("a pure cycle numbers from its first machine and draws its last handoff back", () => {
  const cycle = orderOf({
    machines: ["one", "two", "three"],
    handoffs: [
      { from: "one", to: "two", event: "go" },
      { from: "two", to: "three", event: "go" },
      { from: "three", to: "one", event: "again" },
    ],
  });
  const layout = placeFlow(cycle, { width: CANVAS_632 });
  expectClear(layout);
  expect(layout.arrows.map((arrow) => [arrow.text, arrow.back])).toEqual([
    ["go", false],
    ["go", false],
    ["back to 1: again", true],
  ]);
});

test("machines with no handoff come after the numbered ones, unnumbered, in rows", () => {
  const mixed = orderOf({
    machines: ["cart", "payment", "lonely-one", "lonely-two"],
    handoffs: [{ from: "cart", to: "payment", event: "checkedOut" }],
  });
  const layout = placeFlow(mixed, { width: CANVAS_632 });
  expectClear(layout);
  expect(layout.boxes.map((box) => [box.text, box.order])).toEqual([
    ["1 cart", 1],
    ["2 payment", 2],
    ["lonely-one", undefined],
    ["lonely-two", undefined],
  ]);
});

test("a board with no handoffs is rows of unnumbered machines and no arrows", () => {
  const apart = orderOf({ machines: ["alpha", "beta", "gamma"], handoffs: [] });
  const layout = placeFlow(apart, { width: CANVAS_632 });
  expectClear(layout);
  expect({
    boxes: layout.boxes.map((box) => box.text),
    arrows: layout.arrows.length,
  }).toEqual({ boxes: ["alpha", "beta", "gamma"], arrows: 0 });
});

test("a name too long for a box is cut with an ellipsis and the box stays within its cap", () => {
  const long = "a-machine-name-that-goes-on-and-on-and-on-well-past-the-box";
  const layout = placeFlow(
    orderOf({
      machines: [long, "next"],
      handoffs: [{ from: long, to: "next", event: "go" }],
    }),
    { width: CANVAS_632 },
  );
  const [first] = layout.boxes;
  expect(first?.width).toBeLessThanOrEqual(168);
  expect(first?.text.endsWith("…")).toBe(true);
  expectClear(layout);
});

function checkoutMachine(): VizMachine {
  const file = new URL("../reference/justus-whole-app.json", import.meta.url);
  const whole = JSON.parse(readFileSync(file, "utf8")) as VizMachine;
  const fuzz = whole.fuzz;
  if (fuzz === null) throw new Error("reference is fuzzed");
  const messages: VizFuzzMessage[] = [
    { from: "cart", event: "checkedOut", to: "payment" },
    { from: "payment", event: "paid", to: "packing" },
    { from: "packing", event: "packed", to: "shipping" },
    { from: "payment", event: "declined", to: "cart" },
  ];
  return {
    ...whole,
    id: "checkout",
    actors: ["cart", "payment", "packing", "shipping"],
    fuzz: { ...fuzz, messages },
  };
}

test("the whole app's eighteen boxes stay clear at 632 px", () => {
  const file = new URL("../reference/justus-whole-app.json", import.meta.url);
  const whole = JSON.parse(readFileSync(file, "utf8")) as VizMachine;
  const layout = placeFlow(flowOrder(flowOfBoard({ ...whole, fuzz: null })), {
    width: CANVAS_632,
  });
  expect(layout.boxes.length).toBe(18);
  expectClear(layout);
});

test("the checkout board draws numbered boxes, labelled arrows and the decline dashed", async () => {
  const window = new Window();
  const svg = renderBoard(window.document as unknown as Document, checkoutMachine(), {
    width: 702,
    open: () => {},
  });
  const declined = svg.querySelector('g.message[data-event="declined"]');
  const drawn = {
    boxes: [...svg.querySelectorAll("g.part text")].map((node) => node.textContent),
    arrows: [...svg.querySelectorAll("g.message")].map((node) => [
      node.getAttribute("data-event"),
      node.hasAttribute("data-back"),
    ]),
    declined: [
      declined?.querySelector("path")?.getAttribute("stroke-dasharray"),
      declined?.querySelector("text")?.textContent,
    ],
  };
  await window.happyDOM.close();
  expect(drawn).toEqual({
    boxes: ["1 cart", "2 payment", "3 packing", "4 shipping", "checkout"],
    arrows: [
      ["checkedOut", false],
      ["paid", false],
      ["packed", false],
      ["declined", true],
    ],
    declined: ["4 3", "back to 1: declined"],
  });
});
