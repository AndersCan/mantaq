import { dotGapFor, pathLength, textWidth } from "../layout.ts";
import type { FlowOrder, Handoff } from "./flow.ts";
import type { Point } from "@dagrejs/dagre";

const BOX_HEIGHT = 28;
const BOX_PAD = 12;
const BOX_MAX = 168;
const MARGIN = 12;
const MIN_GAP = 48;
const LABEL_PAD = 16;
const CHANNEL_TOP = 16;
const LEVEL_STEP = 14;
const EMPTY_CHANNEL = 24;
const ELLIPSIS = "…";

/** One box; x and y are its centre. */
export interface FlowBox {
  name: string;
  /** What the box shows: `<order> <name>`, cut with `…` when it does not fit. */
  text: string;
  /** The hand-over number, from 1; undefined for a machine with no handoff. */
  order: number | undefined;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One handoff drawn as an arrow; `back` arrows go to a machine earlier in the order. */
export interface FlowArrow {
  handoff: Handoff;
  back: boolean;
  /** The label: the event, or `back to <order>: <event>` for a back handoff. */
  text: string;
  points: Point[];
  path: string;
  dotGap: number;
  label: Point;
}

export interface FlowLayout {
  width: number;
  height: number;
  boxes: FlowBox[];
  arrows: FlowArrow[];
}

export interface FlowOptions {
  /** The canvas width, in board units. */
  width: number;
}

interface FitInput {
  text: string;
  room: number;
}

/** The edges of one box, and the free gutter on its left. */
interface Spot {
  left: number;
  right: number;
  centerX: number;
  gutter: number;
  top: number;
  midY: number;
  bottom: number;
}

interface ArrowInput {
  handoff: Handoff;
  back: boolean;
  straight: boolean;
  text: string;
  from: Spot;
  target: Spot;
  /** The channel line under the source's row, or the back lane. */
  lineY: number;
  laneY: number;
}

/** A handoff's ends, as indexes into the box list, and the channel line and lane it takes. */
interface Plan {
  handoff: Handoff;
  back: boolean;
  from: number;
  target: number;
  straight: boolean;
  level: number;
  lane: number;
  /** The horizontal run of a back arrow, for ordering its lanes. */
  span: number;
}

function polyline(points: ReadonlyArray<Point>): string {
  const steps: string[] = [];
  for (const [index, point] of points.entries()) {
    const command = index === 0 ? "M" : "L";
    const x = point.x.toFixed(1);
    const y = point.y.toFixed(1);
    steps.push(`${command}${x},${y}`);
  }
  return steps.join(" ");
}

/** The text, cut with `…` until it fits in the room. */
function fitText(input: FitInput): string {
  if (textWidth(input.text) <= input.room) return input.text;
  let cut = input.text;
  while (cut.length > 0 && textWidth(`${cut}${ELLIPSIS}`) > input.room) cut = cut.slice(0, -1);
  return `${cut}${ELLIPSIS}`;
}

function channelHeight(count: number): number {
  return count === 0 ? EMPTY_CHANNEL : CHANNEL_TOP + LEVEL_STEP * count;
}

function arrowOf(input: ArrowInput): FlowArrow {
  const points = pointsOf(input);
  return {
    handoff: input.handoff,
    back: input.back,
    text: input.text,
    points,
    path: polyline(points),
    dotGap: dotGapFor(pathLength(points)),
    label: labelOf(input),
  };
}

/**
 * A straight arrow runs box to box. Any other leaves its source by the channel under the source's
 * row, runs down the gutter before its target and enters the target's left side. A back arrow goes
 * down to its lane under the whole flow, runs along it and comes up the target's gutter.
 */
function pointsOf(input: ArrowInput): Point[] {
  const { from, target } = input;
  if (input.straight) {
    return [
      { x: from.right, y: from.midY },
      { x: target.left, y: from.midY },
    ];
  }
  const start = { x: from.centerX, y: from.bottom };
  if (!input.back) {
    return [
      start,
      { x: from.centerX, y: input.lineY },
      { x: target.gutter, y: input.lineY },
      { x: target.gutter, y: target.midY },
      { x: target.left, y: target.midY },
    ];
  }
  return [
    start,
    { x: from.centerX, y: input.lineY },
    { x: from.gutter, y: input.lineY },
    { x: from.gutter, y: input.laneY },
    { x: target.gutter, y: input.laneY },
    { x: target.gutter, y: target.midY },
    { x: target.left, y: target.midY },
  ];
}

function labelOf(input: ArrowInput): Point {
  const { from, target } = input;
  if (input.straight) return { x: (from.right + target.left) / 2, y: from.midY - 6 };
  if (!input.back) return { x: (from.centerX + target.gutter) / 2, y: input.lineY - 4 };
  return { x: (from.gutter + target.gutter) / 2, y: input.laneY - 4 };
}

/** The sizes of the boxes and the gaps, the rows and columns they fill, and where each sits in them. */
interface Measure {
  names: string[];
  texts: string[];
  box: number;
  gap: number;
  originX: number;
  cols: number;
  rowCount: number;
  rows: number[];
  columns: number[];
  lefts: number[];
}

interface Leg {
  handoff: Handoff;
  back: boolean;
}

interface Layout {
  tops: number[];
  lanesTop: number;
  spots: Spot[];
}

interface ArrowsInput {
  plans: Plan[];
  layout: Layout;
  numbered: string[];
}

function measureOf(order: FlowOrder, options: FlowOptions): Measure {
  const names = [...order.numbered, ...order.apart];
  const texts = names.map((name, index) => {
    const number = index + 1;
    return index < order.numbered.length ? `${number} ${name}` : name;
  });
  let widest = 0;
  for (const text of texts) widest = Math.max(widest, textWidth(text));
  let widestLabel = 0;
  for (const handoff of order.forward)
    widestLabel = Math.max(widestLabel, textWidth(handoff.event));
  const box = Math.min(BOX_MAX, widest + 2 * BOX_PAD);
  const gap = Math.max(MIN_GAP, widestLabel + LABEL_PAD);
  const originX = MARGIN + gap / 2;
  const fitting = Math.floor((options.width - 2 * MARGIN - gap / 2 + gap) / (box + gap));
  const cols = Math.min(names.length, Math.max(1, fitting));
  const rowCount = Math.ceil(names.length / cols);
  const perRow = Math.floor(names.length / rowCount);
  const extra = names.length % rowCount;
  const rows: number[] = [];
  const columns: number[] = [];
  for (let row = 0; row < rowCount; row++) {
    const count = perRow + (row < extra ? 1 : 0);
    for (let col = 0; col < count; col++) {
      rows.push(row);
      columns.push(col);
    }
  }
  const lefts: number[] = [];
  for (let col = 0; col < cols; col++) lefts.push(originX + col * (box + gap));
  return { names, texts, box, gap, originX, cols, rowCount, rows, columns, lefts };
}

function legsOf(order: FlowOrder): Leg[] {
  return [
    ...order.forward.map((handoff) => ({ handoff, back: false })),
    ...order.back.map((handoff) => ({ handoff, back: true })),
  ];
}

/** Each handoff's ends, and the channel line (or lane) it takes. */
function plansOf(measure: Measure, order: FlowOrder): Plan[] {
  const plans: Plan[] = [];
  for (const leg of legsOf(order)) {
    const from = measure.names.indexOf(leg.handoff.from);
    const target = measure.names.indexOf(leg.handoff.to);
    const sameRow = measure.rows[from] === measure.rows[target];
    const next = measure.columns[target] === measure.columns[from] + 1;
    const straight = !leg.back && sameRow && next;
    const span = Math.abs(
      measure.lefts[measure.columns[from]] - measure.lefts[measure.columns[target]],
    );
    plans.push({
      handoff: leg.handoff,
      back: leg.back,
      from,
      target,
      straight,
      level: 0,
      lane: 0,
      span,
    });
  }
  const channelUse = Array.from({ length: measure.rowCount }, () => 0);
  for (const plan of plans) {
    if (plan.straight) continue;
    const row = measure.rows[plan.from];
    plan.level = channelUse[row];
    channelUse[row] += 1;
  }
  const lanesBySpan = plans.filter((plan) => plan.back);
  lanesBySpan.sort((first, second) => first.span - second.span);
  for (const plan of lanesBySpan) plan.lane = lanesBySpan.indexOf(plan);
  return plans;
}

/** The channel under each row sizes itself to the arrows that leave it. */
interface LayoutInput {
  measure: Measure;
  plans: Plan[];
}

function layoutOf(input: LayoutInput): Layout {
  const { measure, plans } = input;
  const tops: number[] = [];
  let lanesTop = MARGIN;
  for (let row = 0; row < measure.rowCount; row++) {
    const leaving = plans.filter(
      (plan) => !plan.straight && measure.rows[plan.from] === row,
    ).length;
    tops.push(lanesTop);
    lanesTop += BOX_HEIGHT + channelHeight(leaving);
  }
  const spots: Spot[] = measure.names.map((_, index) => {
    const left = measure.lefts[measure.columns[index]];
    const top = tops[measure.rows[index]];
    return {
      left,
      right: left + measure.box,
      centerX: left + measure.box / 2,
      gutter: left - measure.gap / 2,
      top,
      midY: top + BOX_HEIGHT / 2,
      bottom: top + BOX_HEIGHT,
    };
  });
  return { tops, lanesTop, spots };
}

interface BoxesInput {
  measure: Measure;
  order: FlowOrder;
  layout: Layout;
}

function boxesOf(input: BoxesInput): FlowBox[] {
  const { measure, order, layout } = input;
  return measure.names.map((name, index) => {
    const spot = layout.spots[index];
    return {
      name,
      text: fitText({ text: measure.texts[index], room: measure.box - 2 * BOX_PAD }),
      order: index < order.numbered.length ? index + 1 : undefined,
      x: spot.centerX,
      y: spot.midY,
      width: measure.box,
      height: BOX_HEIGHT,
    };
  });
}

function arrowsOf(input: ArrowsInput): FlowArrow[] {
  return input.plans.map((plan) => {
    const from = input.layout.spots[plan.from];
    const target = input.layout.spots[plan.target];
    const lineY = from.bottom + CHANNEL_TOP + LEVEL_STEP * plan.level;
    const laneY = input.layout.lanesTop + CHANNEL_TOP + LEVEL_STEP * plan.lane;
    const number = input.numbered.indexOf(plan.handoff.to) + 1;
    const text = plan.back ? `back to ${number}: ${plan.handoff.event}` : plan.handoff.event;
    return arrowOf({
      handoff: plan.handoff,
      back: plan.back,
      straight: plan.straight,
      text,
      from,
      target,
      lineY,
      laneY,
    });
  });
}

/**
 * Lays the boxes out in rows, numbered boxes first in reading order, rows balanced and as many
 * columns as the width holds. Each arrow takes its own channel line or lane, so labels never overlap.
 */
export function placeFlow(order: FlowOrder, options: FlowOptions): FlowLayout {
  const measure = measureOf(order, options);
  if (measure.names.length === 0) return { width: 0, height: 0, boxes: [], arrows: [] };
  const plans = plansOf(measure, order);
  const layout = layoutOf({ measure, plans });
  const backCount = order.back.length;
  const lastLane = layout.lanesTop + CHANNEL_TOP + LEVEL_STEP * (backCount - 1);
  const lastRowBottom = layout.tops[measure.rowCount - 1] + BOX_HEIGHT;
  const bottomEdge = backCount === 0 ? lastRowBottom : lastLane;
  return {
    width: measure.originX + measure.cols * measure.box + (measure.cols - 1) * measure.gap + MARGIN,
    height: bottomEdge + MARGIN,
    boxes: boxesOf({ measure, order, layout }),
    arrows: arrowsOf({ plans, layout, numbered: order.numbered }),
  };
}
