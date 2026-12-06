// @vitest-environment happy-dom
import { BOARD_PX_PER_UNIT, renderBoard } from "../graph.ts";
import { expect, test } from "vite-plus/test";
import type { Flow, FlowOrder } from "./flow.ts";
import type { FlowArrow, FlowBox, FlowLayout } from "./place.ts";
import { flowOfBoard, flowOrder } from "./flow.ts";
import { placeFlow, strictlyBetween } from "./place.ts";
import type { VizFuzzMessage, VizMachine } from "../../schema.ts";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { textWidth } from "../layout.ts";

const EDGE = 0.5;
/** The gutter step between arrows entering one box, in board units (`LANE_STEP` in place.ts). */
const LANE_STEP = 8;
const CLEAR = 8;
const CANVAS_632 = 632 / BOARD_PX_PER_UNIT;
const CANVAS_1280 = 1280 / BOARD_PX_PER_UNIT;
const whole: VizMachine = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "reference", "justus-whole-app.json"), "utf8"),
);
/** The padding inside each box, in board units (`BOX_PAD` in place.ts). */
const BOX_PAD = 12;
/** The canvas margin, in board units (`MARGIN` in place.ts). */
const MARGIN = 12;
/** One line of channel or label, in board units (`LEVEL_STEP` in place.ts). */
const LEVEL = 14;
const BOX_HEIGHT = 28;
const EMPTY_CHANNEL = 24;
const CHANNEL_TOP = 16;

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

/** Long machines in a chain, with two hand-backs: station 4 retries station 2, station 8 back to 4. */
function chainOf(count: number): FlowOrder {
  const names = Array.from({ length: count }, (_, index) => {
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

interface Corner {
  x: number;
  y: number;
}

interface Segment {
  from: Corner;
  to: Corner;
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

function segmentsOf(arrow: FlowArrow): Segment[] {
  const segments: Segment[] = [];
  for (let index = 1; index < arrow.points.length; index++) {
    segments.push({ from: arrow.points[index - 1], to: arrow.points[index] });
  }
  return segments;
}

interface Interval {
  low: number;
  high: number;
}

interface Ends {
  from: number;
  to: number;
}

function spanOf(ends: Ends): Interval {
  return { low: Math.min(ends.from, ends.to), high: Math.max(ends.from, ends.to) };
}

/** How far two intervals overlap, in board units; negative when they are apart. */
function overlapOf(first: Interval, second: Interval): number {
  return Math.min(first.high, second.high) - Math.max(first.low, second.low);
}

/** Whether two axis-aligned segments cross inside both, or run along each other for a length. */
function meets(first: Segment, second: Segment): boolean {
  const firstFlat = first.from.y === first.to.y;
  const secondFlat = second.from.y === second.to.y;
  if (firstFlat && secondFlat) {
    const along = overlapOf(
      spanOf({ from: first.from.x, to: first.to.x }),
      spanOf({ from: second.from.x, to: second.to.x }),
    );
    return Math.abs(first.from.y - second.from.y) < EDGE && along > EDGE;
  }
  if (!firstFlat && !secondFlat) {
    const along = overlapOf(
      spanOf({ from: first.from.y, to: first.to.y }),
      spanOf({ from: second.from.y, to: second.to.y }),
    );
    return Math.abs(first.from.x - second.from.x) < EDGE && along > EDGE;
  }
  const flat = firstFlat ? first : second;
  const upright = firstFlat ? second : first;
  const x = upright.from.x;
  const y = flat.from.y;
  const across = spanOf({ from: flat.from.x, to: flat.to.x });
  const down = spanOf({ from: upright.from.y, to: upright.to.y });
  return (
    x > across.low + EDGE && x < across.high - EDGE && y > down.low + EDGE && y < down.high - EDGE
  );
}

function wireClashes(first: FlowArrow, second: FlowArrow): number {
  let count = 0;
  for (const segment of segmentsOf(first)) {
    for (const other of segmentsOf(second)) {
      if (meets(segment, other)) count++;
    }
  }
  return count;
}

interface NamedBox {
  layout: FlowLayout;
  name: string;
}

function boxNamed(query: NamedBox): FlowBox {
  const box = query.layout.boxes.find((candidate) => candidate.name === query.name);
  if (!box) throw new Error(`no box named ${query.name}`);
  return box;
}

interface PointOf {
  arrow: FlowArrow;
  index: number;
}

function pointAt(query: PointOf): Corner {
  const point = query.arrow.points[query.index];
  if (!point) throw new Error(`no point ${query.index} on ${query.arrow.text}`);
  return point;
}

/** Every layout promise that holds for any flow: on the canvas, boxes apart, arrows around boxes, labels apart. */
function expectClear(layout: FlowLayout): void {
  for (const box of layout.boxes) {
    const rect = rectOf(box);
    expect(onCanvas(layout, { x: rect.left, y: rect.top })).toBe(true);
    expect(onCanvas(layout, { x: rect.right, y: rect.bottom })).toBe(true);
  }
  for (const arrow of layout.arrows) {
    expect(arrow.path.startsWith("M")).toBe(true);
    for (const point of arrow.points) expect(onCanvas(layout, point)).toBe(true);
    const half = textWidth(arrow.text) / 2;
    expect(arrow.label.x - half).toBeGreaterThanOrEqual(0);
    expect(arrow.label.x + half).toBeLessThanOrEqual(layout.width);
  }
  const lefts = layout.boxes.map((box) => rectOf(box).left);
  const tops = layout.boxes.map((box) => rectOf(box).top);
  const first = layout.boxes.find((box) => box.order === 1);
  const corner = first ? [rectOf(first).left, rectOf(first).top] : [];
  expect(corner).toEqual(first ? [Math.min(...lefts), Math.min(...tops)] : []);
  for (const [index, box] of layout.boxes.entries()) {
    for (const other of layout.boxes.slice(index + 1)) {
      expect(overlaps(rectOf(box), rectOf(other))).toBe(false);
    }
  }
  for (const arrow of layout.arrows) expect(crossingsOf(layout, arrow)).toBe(0);

  const reading = [...layout.boxes].sort(
    (earlier, later) => earlier.y - later.y || earlier.x - later.x,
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

function onCanvas(layout: FlowLayout, point: Corner): boolean {
  return point.x >= 0 && point.x <= layout.width && point.y >= 0 && point.y <= layout.height;
}

/** The most boxes in any row, at a canvas width. */
function columnsAt(width: number): number {
  return Math.max(...rowsOf(placeFlow(chainOf(10), { width })));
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

test("straight arrows have two points, and every other arrow takes a channel or a lane", () => {
  const layout = placeFlow(checkout, { width: CANVAS_632 });
  expect(layout.arrows.map((arrow) => arrow.points.length)).toEqual([2, 5, 2, 7]);
});

test("every point of every arrow has a finite place, back arrows on their lanes included", () => {
  const layout = placeFlow(
    chainWithBacks(6, [
      [4, 2],
      [6, 3],
    ]),
    { width: CANVAS_632 },
  );
  for (const arrow of layout.arrows) {
    for (const point of arrow.points) {
      expect(Number.isFinite(point.x)).toBe(true);
      expect(Number.isFinite(point.y)).toBe(true);
    }
  }
});

test("back arrows into one box take their entry by lane, not by source: the shallower lane enters higher", () => {
  const names = ["a", "b", "c", "d", "e", "f", "g"].map(
    (letter) => `station-${letter}-line-workflow`,
  );
  const handoffs = [];
  for (let index = 0; index < names.length - 1; index++) {
    handoffs.push({ from: names[index], to: names[index + 1], event: "next" });
  }
  handoffs.push({ from: names[4], to: names[0], event: "reset" });
  handoffs.push({ from: names[2], to: names[0], event: "retry" });
  const layout = placeFlow(orderOf({ machines: names, handoffs }), { width: CANVAS_632 });
  const reset = layout.arrows.find((arrow) => arrow.text === "back to 1: reset");
  const retry = layout.arrows.find((arrow) => arrow.text === "back to 1: retry");
  // The reset arrow runs its lane above the retry arrow's, so it must also enter the box above.
  expect(reset?.points[3]?.y).toBeLessThan(retry?.points[3]?.y ?? Number.NaN);
  expect(reset?.points.at(-2)?.y).toBeLessThan(retry?.points.at(-2)?.y ?? Number.NaN);
});

test("a value counts as strictly between two ends only clear of each end by EDGE", () => {
  expect(strictlyBetween({ value: 5, low: 0, high: 10 })).toBe(true);
  expect(strictlyBetween({ value: 10 - EDGE - 0.01, low: 0, high: 10 })).toBe(true);
  expect(strictlyBetween({ value: 0 + EDGE, low: 0, high: 10 })).toBe(false);
  expect(strictlyBetween({ value: 10 - EDGE, low: 0, high: 10 })).toBe(false);
  expect(strictlyBetween({ value: 0 + EDGE + 0.01, low: 0, high: 10 })).toBe(true);
  expect(strictlyBetween({ value: EDGE, low: 10, high: 0 })).toBe(false);
  expect(strictlyBetween({ value: 10 - EDGE, low: 10, high: 0 })).toBe(false);
});

test("each label sits beside its own line: above a straight run, above its channel, above its lane", () => {
  const layout = placeFlow(checkout, { width: CANVAS_632 });
  const [checkedOut, paid, , declined] = layout.arrows;
  const missing = !checkedOut || !paid || !declined;
  if (missing) throw new Error("checkout arrows missing");
  const cart = boxNamed({ layout, name: "cart" });
  expect(checkedOut.label.y).toBeLessThan(cart.y);
  expect(checkedOut.label.y).toBeGreaterThan(cart.y - LEVEL);

  const channelY = pointAt({ arrow: paid, index: 1 }).y;
  expect(paid.label.y).toBeLessThan(channelY);
  expect(paid.label.y).toBeGreaterThan(pointAt({ arrow: paid, index: 0 }).y);
  const paidMid = (pointAt({ arrow: paid, index: 1 }).x + pointAt({ arrow: paid, index: 2 }).x) / 2;
  expect(paid.label.x).toBeCloseTo(paidMid);

  const laneY = pointAt({ arrow: declined, index: 3 }).y;
  expect(declined.label.y).toBeLessThan(laneY);
  expect(declined.label.y).toBeGreaterThan(laneY - LEVEL);
  const runsMid =
    (pointAt({ arrow: declined, index: 2 }).x + pointAt({ arrow: declined, index: 4 }).x) / 2;
  expect(declined.label.x).toBeCloseTo(runsMid);
  // The back arrow takes a channel below the forward one, so its own line sits lower.
  expect(pointAt({ arrow: declined, index: 1 }).y).toBeGreaterThan(channelY);
});

test("the back lanes start one empty channel under the last row when nothing leaves that row", () => {
  const layout = placeFlow(checkout, { width: CANVAS_632 });
  const declined = layout.arrows.find((arrow) => arrow.back);
  if (!declined) throw new Error("the decline is missing");
  const shipping = boxNamed({ layout, name: "shipping" });
  // Half a box to the row's bottom, the empty channel, then the lane's first line.
  const expected = shipping.y + BOX_HEIGHT / 2 + EMPTY_CHANNEL + CHANNEL_TOP;
  expect(pointAt({ arrow: declined, index: 3 }).y).toBe(expected);
});

test("back lanes run shortest span first, nest outward, and sit below every channel", () => {
  const flow = orderOf({
    machines: ["a", "b", "c", "d"],
    handoffs: [
      { from: "a", to: "b", event: "next" },
      { from: "b", to: "c", event: "next" },
      { from: "c", to: "d", event: "next" },
      { from: "d", to: "c", event: "retry" },
      { from: "d", to: "a", event: "reset" },
    ],
  });
  const layout = placeFlow(flow, { width: CANVAS_632 });
  expectClear(layout);
  const retry = layout.arrows.find((arrow) => arrow.handoff.event === "retry");
  const reset = layout.arrows.find((arrow) => arrow.handoff.event === "reset");
  if (!retry || !reset) throw new Error("back arrows missing");
  expect(pointAt({ arrow: retry, index: 3 }).y).toBeLessThan(pointAt({ arrow: reset, index: 3 }).y);
  expect(pointAt({ arrow: reset, index: 2 }).x).toBeGreaterThan(
    pointAt({ arrow: retry, index: 2 }).x,
  );
  expect(pointAt({ arrow: reset, index: 4 }).x).toBeLessThan(pointAt({ arrow: retry, index: 4 }).x);
  const channels: number[] = [];
  for (const arrow of layout.arrows) {
    if (arrow.points.length > 2) channels.push(pointAt({ arrow, index: 1 }).y);
  }
  expect(Math.max(...channels)).toBeLessThan(pointAt({ arrow: retry, index: 3 }).y);
});

test("the checkout at 1280 px fits its four machines in one row", () => {
  const layout = placeFlow(checkout, { width: CANVAS_1280 });
  expectClear(layout);
  expect(rowsOf(layout)).toEqual([4]);
});

test("a third column appears exactly when the canvas holds it, and never outgrows the canvas", () => {
  let first = 0;
  for (let width = 300; width <= 900 && first === 0; width++) {
    if (columnsAt(width) >= 3) first = width;
  }
  expect(first).toBeGreaterThan(0);
  expect(columnsAt(first - 1)).toBe(2);
  expect(placeFlow(chainOf(10), { width: first }).width).toBeLessThanOrEqual(first);
});

test("ten long machines wrap into rows of 3, 3, 2 and 2 at 632 px, and stay clear", () => {
  const layout = placeFlow(chainOf(10), { width: CANVAS_632 });
  expectClear(layout);
  expect(rowsOf(layout)).toEqual([3, 3, 2, 2]);
  expect(layout.width).toBeLessThanOrEqual(CANVAS_632);
  const points = layout.arrows.flatMap((arrow) => arrow.points.map((point) => point.x));
  const minX = Math.min(...points, ...layout.boxes.map((box) => rectOf(box).left));
  expect(minX).toBe(MARGIN);
  expect(layout.width - Math.max(...points)).toBeGreaterThanOrEqual(MARGIN);
});

test("the same ten machines at 1280 px wrap into two rows of five and stay clear", () => {
  const layout = placeFlow(chainOf(10), { width: CANVAS_1280 });
  expectClear(layout);
  expect(rowsOf(layout)).toEqual([5, 5]);
});

test("twenty long machines wrap into balanced rows at 632 px and stay clear", () => {
  const layout = placeFlow(chainOf(20), { width: CANVAS_632 });
  expectClear(layout);
  const rows = rowsOf(layout);
  expect(rows.reduce((sum, count) => sum + count, 0)).toBe(20);
  expect(Math.max(...rows) - Math.min(...rows)).toBeLessThanOrEqual(1);
});

test("more width never gives fewer columns, and each step stays clear", () => {
  let previous = 0;
  for (let width = 200; width <= 1400; width += 20) {
    const layout = placeFlow(chainOf(10), { width });
    const columns = Math.max(...rowsOf(layout));
    expect(columns).toBeGreaterThanOrEqual(previous);
    previous = columns;
  }
  expectClear(placeFlow(chainOf(10), { width: 400 }));
});

test("the whole app's eighteen boxes wrap at 300 px and at 1400 px, and stay clear", () => {
  const flow = flowOfBoard({ ...whole, fuzz: null });
  const narrow = placeFlow(orderOf(flow), { width: 300 / BOARD_PX_PER_UNIT });
  const wide = placeFlow(orderOf(flow), { width: 1400 / BOARD_PX_PER_UNIT });
  expect(narrow.boxes.length).toBe(18);
  expectClear(narrow);
  expectClear(wide);
  expect(rowsOf(narrow).length).toBeGreaterThan(rowsOf(wide).length);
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

const merging = orderOf({
  machines: ["a", "b", "c"],
  handoffs: [
    { from: "a", to: "c", event: "left-event" },
    { from: "b", to: "c", event: "right-event" },
  ],
});

/** Six long machines in a chain, with hand-backs: station 4 retries station 2, station 6 station 3. */
function chainWithBacks(count: number, backs: Array<[number, number]>): FlowOrder {
  const names = Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return `station-${number}-line-workflow`;
  });
  const handoffs = [];
  for (let index = 0; index < names.length - 1; index++) {
    handoffs.push({ from: names[index], to: names[index + 1], event: "next" });
  }
  for (const [from, target] of backs) {
    handoffs.push({ from: names[from - 1], to: names[target - 1], event: "retry" });
  }
  return orderOf({ machines: names, handoffs });
}

test("two arrows into one box enter at their own points: the straight one above the dropped one", () => {
  const layout = placeFlow(merging, { width: CANVAS_632 });
  expectClear(layout);
  const target = rectOf(boxNamed({ layout, name: "c" }));
  const ends = layout.arrows.map((arrow) => arrow.points.at(-1));
  expect(ends).toEqual([
    { x: target.left, y: target.top + (BOX_HEIGHT * 2) / 3 },
    { x: target.left, y: target.top + BOX_HEIGHT / 3 },
  ]);
});

/** The segment pairs of two arrows that run along each other for a length, and that cross at a right angle. */
function clashesOf(first: FlowArrow, second: FlowArrow): { shared: number; crossed: number } {
  let shared = 0;
  let crossed = 0;
  for (const segment of segmentsOf(first)) {
    for (const other of segmentsOf(second)) {
      if (!meets(segment, other)) continue;
      const sameWay = (segment.from.y === segment.to.y) === (other.from.y === other.to.y);
      if (sameWay) shared++;
      else crossed++;
    }
  }
  return { shared, crossed };
}

test("arrows from different machines share no run, and a forward arrow crosses only back ones, listed", () => {
  for (const order of [
    merging,
    chainOf(10),
    chainWithBacks(6, [
      [4, 2],
      [6, 3],
    ]),
  ]) {
    for (const width of [CANVAS_632, CANVAS_1280]) {
      const layout = placeFlow(order, { width });
      expectClear(layout);
      for (const arrow of layout.arrows) {
        let listed = 0;
        for (const other of layout.arrows) {
          if (other === arrow) continue;
          const { shared, crossed } = clashesOf(arrow, other);
          const sameSource = arrow.handoff.from === other.handoff.from;
          expect(sameSource ? 0 : shared).toBe(0);
          const bothForward = !arrow.back && !other.back;
          expect(bothForward ? crossed : 0).toBe(0);
          if (arrow.back !== other.back) listed += crossed;
        }
        expect(arrow.crossings.length).toBe(listed);
      }
    }
  }
});

test("back arrows crossing back arrows stay at today's counts: ten-chain 632 px, six-chain 632 and 1280 px", () => {
  const backs: Array<[number, number]> = [
    [4, 2],
    [6, 3],
  ];
  const cases: Array<[FlowOrder, number, number]> = [
    [chainOf(10), CANVAS_632, 1],
    [chainWithBacks(6, backs), CANVAS_632, 2],
    [chainWithBacks(6, backs), CANVAS_1280, 1],
  ];
  for (const [order, width, most] of cases) {
    const { arrows } = placeFlow(order, { width });
    let crossed = 0;
    for (const [index, arrow] of arrows.entries()) {
      for (const other of arrows.slice(index + 1)) {
        if (arrow.back && other.back) crossed += clashesOf(arrow, other).crossed;
      }
    }
    expect(crossed).toBeLessThanOrEqual(most);
  }
});

test("a fan-in of twelve into one box keeps every gutter inside the box's left margin", () => {
  const sources = Array.from({ length: 12 }, (_, index) => `src-${index}`);
  const order = orderOf({
    machines: [...sources, "sink"],
    handoffs: sources.map((from) => ({ from, to: "sink", event: `${from}-done` })),
  });
  const { arrows } = placeFlow(order, { width: CANVAS_1280 });
  const into = arrows.filter((arrow) => arrow.handoff.to === "sink" && !arrow.back);
  expect(into.length).toBe(12);
  for (const wire of into.filter((arrow) => arrow.points.length === 5)) {
    const [, , , gutter, enter] = wire.points;
    expect(gutter.x).toBeLessThan(enter.x);
    expect(enter.x - gutter.x).toBeLessThanOrEqual(LANE_STEP * 12);
  }
});

test("a fan-in into a tight row clamps its gutter step so every gutter stays in the gap beside the box", () => {
  const sources = Array.from({ length: 12 }, (_, index) => `src-${index}`);
  const order = orderOf({
    machines: [...sources, "sink"],
    handoffs: sources.map((from) => ({ from, to: "sink", event: `${from}-done` })),
  });
  const layout = placeFlow(order, { width: CANVAS_632 });
  const sink = layout.boxes.find((box) => box.name === "sink");
  if (!sink) throw new Error("the sink box is missing");
  const row: FlowBox[] = [];
  for (const box of layout.boxes) if (box.y === sink.y) row.push(box);
  row.sort((first, second) => first.x - second.x);
  const at = row.indexOf(sink);
  expect(at).toBeGreaterThan(0);
  const left = sink.x - sink.width / 2;
  const previous = row[at - 1];
  const gap = left - (previous.x + previous.width / 2);
  const into: FlowArrow[] = [];
  for (const arrow of layout.arrows) {
    if (arrow.handoff.to === "sink" && !arrow.back) into.push(arrow);
  }
  for (const wire of into) {
    if (wire.points.length !== 5) continue;
    const [, , , gutter, enter] = wire.points;
    expect(enter.x).toBeCloseTo(left, 5);
    expect(gutter.x).toBeGreaterThanOrEqual(left - gap / 2 - EDGE);
    expect(gutter.x).toBeLessThanOrEqual(left + EDGE);
  }
});

test("two back arrows into one box enter in lane order: the shallower lane higher", () => {
  const twoBacks = orderOf({
    machines: ["a", "b", "c", "d"],
    handoffs: [
      { from: "a", to: "b", event: "next" },
      { from: "b", to: "c", event: "next" },
      { from: "c", to: "d", event: "next" },
      { from: "d", to: "b", event: "reset" },
      { from: "c", to: "b", event: "retry" },
    ],
  });
  const layout = placeFlow(twoBacks, { width: CANVAS_1280 });
  const retry = layout.arrows.find((arrow) => arrow.text === "back to 2: retry");
  const reset = layout.arrows.find((arrow) => arrow.text === "back to 2: reset");
  expect(retry?.points.at(-1)?.y).toBeLessThan(reset?.points.at(-1)?.y ?? Number.NaN);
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

test("a back arrow inside one column keeps its runs apart and its label on the canvas", () => {
  const twoInOneColumn = orderOf({
    machines: ["alpha", "beta"],
    handoffs: [
      { from: "alpha", to: "beta", event: "go" },
      { from: "beta", to: "alpha", event: "retryLater" },
    ],
  });
  const layout = placeFlow(twoInOneColumn, { width: 100 });
  const back = layout.arrows.find((arrow) => arrow.back);
  const points = back?.points ?? [];
  let retraces = false;
  for (let index = 1; index < points.length; index++) {
    const before = points[index - 1];
    const after = points[index];
    if (before?.x === after?.x && before?.y === after?.y) retraces = true;
  }
  expect(retraces).toBe(false);
  expectClear(layout);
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

test("a name too long for a box is cut with an ellipsis and fits inside the box's padding", () => {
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
  expect(textWidth(first?.text ?? "")).toBeLessThanOrEqual((first?.width ?? 0) - 2 * BOX_PAD);
  expectClear(layout);
});

test("every arrow label keeps 8 units clear of every other arrow's entry drop and entry run", () => {
  const backs: Array<[number, number]> = [
    [4, 2],
    [6, 3],
  ];
  // Approximate label ink: the text sits on its baseline, ~10 units up and ~3 down.
  const ASCENT = 10;
  const DESCENT = 3;
  const cases: Array<[FlowOrder, number]> = [
    [checkout, CANVAS_632],
    [checkout, CANVAS_1280],
    [chainOf(10), CANVAS_632],
    [chainWithBacks(6, backs), CANVAS_1280],
  ];
  for (const [order, width] of cases) {
    const { arrows } = placeFlow(order, { width });
    for (const arrow of arrows) {
      const half = textWidth(arrow.text) / 2 + CLEAR;
      const around: Rect = {
        left: arrow.label.x - half,
        right: arrow.label.x + half,
        top: arrow.label.y - ASCENT - CLEAR,
        bottom: arrow.label.y + DESCENT + CLEAR,
      };
      for (const other of arrows) {
        // Forward arrows' entry drops and runs are the ones this layout spreads; a back arrow's way up is the lane's, not checked here.
        if (other === arrow || other.back) continue;
        const entry = segmentsOf(other).slice(-2);
        for (const segment of entry) {
          expect(crosses(around, segment), `${arrow.text} x ${other.text}`).toBe(false);
        }
      }
    }
  }
});

test("the checkout's decline runs no wire across a straight arrow, at 632 and 1280 px", () => {
  for (const width of [CANVAS_632, CANVAS_1280]) {
    const layout = placeFlow(checkout, { width });
    for (const [index, arrow] of layout.arrows.entries()) {
      for (const other of layout.arrows.slice(index + 1)) {
        if (arrow.handoff.from === other.handoff.from) continue;
        expect(wireClashes(arrow, other), `${arrow.text} x ${other.text}`).toBe(0);
      }
    }
  }
});

function checkoutMachine(): VizMachine {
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
  const layout = placeFlow(orderOf(flowOfBoard({ ...whole, fuzz: null })), {
    width: CANVAS_632,
  });
  expect(layout.boxes.length).toBe(18);
  expectClear(layout);
});

interface AriaOf {
  board: string;
  parts: string[];
  arrows: string[];
}

/** The aria labels the board gives its canvas, its boxes and its arrows, read from a rendering. */
function ariaOf(machine: VizMachine): AriaOf {
  const svg = renderBoard(document, { machine, width: 702, open: () => {} });
  const parts = [...svg.querySelectorAll("g.part")];
  const arrows = [...svg.querySelectorAll("g.message")];
  return {
    board: svg.getAttribute("aria-label") ?? "",
    parts: parts.map((node) => node.getAttribute("aria-label") ?? ""),
    arrows: arrows.map((node) => node.getAttribute("aria-label") ?? ""),
  };
}

test("the checkout board reads its order in each box and its handoffs in each arrow", () => {
  const aria = ariaOf(checkoutMachine());
  expect(aria).toEqual({
    board: "Flow of 5 machines, in order",
    parts: [
      "Machine 1: cart. Hands to 2 payment on checkedOut.",
      "Machine 2: payment. Hands to 3 packing on paid. Hands to 1 cart on declined.",
      "Machine 3: packing. Hands to 4 shipping on packed.",
      "Machine 4: shipping.",
      "Machine checkout.",
    ],
    arrows: [
      "Back handoff: payment to cart on declined",
      "Handoff: cart to payment on checkedOut",
      "Handoff: payment to packing on paid",
      "Handoff: packing to shipping on packed",
    ],
  });
});

test("a board with no handoffs says so, and its boxes name only their machine", () => {
  const aria = ariaOf({ ...whole, fuzz: null });
  const named = aria.parts.every(
    (label) => label.startsWith("Machine ") && !label.includes("Hands to"),
  );
  expect({ board: aria.board, arrows: aria.arrows, boxes: aria.parts.length, named }).toEqual({
    board: "18 machines, no handoffs between them",
    arrows: [],
    boxes: 18,
    named: true,
  });
});

test("the checkout board draws numbered boxes, labelled arrows and the decline dashed", () => {
  const svg = renderBoard(document, { machine: checkoutMachine(), width: 702, open: () => {} });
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
  expect(drawn).toEqual({
    boxes: ["1 cart", "2 payment", "3 packing", "4 shipping", "checkout"],
    arrows: [
      ["declined", true],
      ["checkedOut", false],
      ["paid", false],
      ["packed", false],
    ],
    declined: ["4 3", "back to 1: declined"],
  });
});

test("an empty order lays out no canvas", () => {
  const layout = placeFlow(orderOf({ machines: [], handoffs: [] }), { width: CANVAS_632 });
  expect(layout).toEqual({ width: 0, height: 0, boxes: [], arrows: [] });
});

test("a canvas narrower than one column still stacks the machines one per row", () => {
  const layout = placeFlow(chainOf(10), { width: 100 });
  expect(rowsOf(layout)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
});

test("a box wider than the canvas still takes the first row, at the top margin", () => {
  const layout = placeFlow(checkout, { width: 10 });
  const first = boxNamed({ layout, name: "cart" });
  expect(first.width).toBeGreaterThan(10);
  expect(rectOf(first).top).toBe(MARGIN);
  expect(rowsOf(layout)).toEqual([1, 1, 1, 1]);
});

test("back lanes move the forward boxes right by one lane, and keep their spacing", () => {
  /** One back lane's step, in board units (`LANE_STEP` in place.ts). */
  const LANE = 8;
  const forward = orderOf({
    machines: ["cart", "payment", "packing", "shipping"],
    handoffs: [
      { from: "cart", to: "payment", event: "checkedOut" },
      { from: "payment", to: "packing", event: "paid" },
      { from: "packing", to: "shipping", event: "packed" },
    ],
  });
  const withBack = placeFlow(checkout, { width: CANVAS_1280 });
  const alone = placeFlow(forward, { width: CANVAS_1280 });
  const shifts = alone.boxes.map((box) => {
    const moved = withBack.boxes.find((other) => other.name === box.name);
    return { name: box.name, dx: (moved?.x ?? NaN) - box.x, dy: (moved?.y ?? NaN) - box.y };
  });
  expect(shifts).toEqual(alone.boxes.map((box) => ({ name: box.name, dx: LANE, dy: 0 })));
});
