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
const LANE_STEP = 8;
const EMPTY_CHANNEL = 24;

/** The line step of a label that wraps over several lines. */
export const LABEL_LINE = 14;
const ELLIPSIS = "…";
/** How close, in board units, a crossing must sit to a run end to count as a touch rather than a cross. */
const EDGE = 0.5;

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
  /** The label's lines, top first: the text itself unless it is too wide for its room. */
  lines: string[];
  points: Point[];
  path: string;
  dotGap: number;
  /** The baseline of the label's last line; the lines above it run up from there. */
  label: Point;
  /** Where a back arrow crosses a forward one: listed on both arrows of each such pair. */
  crossings: Array<{ x: number; y: number }>;
}

export interface FlowLayout {
  width: number;
  height: number;
  boxes: FlowBox[];
  arrows: FlowArrow[];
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
  /** A back arrow's runs: down from the source's row to the lane, up to the target. */
  down: number;
  up: number;
  /** Where the arrow enters the target's left side, and the x of its run down the target's gutter. */
  entryY: number;
  vx: number;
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
  text: string;
  lines: string[];
  /** The label lines beyond the first, which push the arrow's channel line and lane down. */
  extra: number;
  /** The channel line's y below its row's bottom, and the lane's y below the lanes' top. */
  lineAt: number;
  laneAt: number;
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

interface FitInput {
  text: string;
  room: number;
}

/** The text, cut with `…` until it fits in the room. */
function fitText(input: FitInput): string {
  if (textWidth(input.text) <= input.room) return input.text;
  let cut = input.text;
  while (cut.length > 0 && textWidth(`${cut}${ELLIPSIS}`) > input.room) cut = cut.slice(0, -1);
  return `${cut}${ELLIPSIS}`;
}

/** Where a label may break: after `_` or `-`, and between a lower-case and an upper-case letter. */
const BREAK_AFTER = /(?<=[_-])|(?<=[a-z])(?=[A-Z])/;

/** Cuts one piece by character into parts that each fit, one character at least each. */
function cutPiece(input: FitInput): string[] {
  const cut: string[] = [];
  let current = "";
  for (const char of input.text) {
    if (current !== "" && textWidth(`${current}${char}`) > input.room) {
      cut.push(current);
      current = "";
    }
    current += char;
  }
  if (current !== "") cut.push(current);
  return cut;
}

/** The text in lines that each fit the room, broken at BREAK_AFTER; joined back, the lines give the text. */
function wrapLabel(input: FitInput): string[] {
  if (textWidth(input.text) <= input.room) return [input.text];
  const lines: string[] = [];
  let current = "";
  for (const piece of input.text.split(BREAK_AFTER)) {
    if (piece === "") continue;
    if (textWidth(`${current}${piece}`) <= input.room) {
      current += piece;
      continue;
    }
    if (current !== "") lines.push(current);
    const cut = cutPiece({ text: piece, room: input.room });
    current = cut.pop() ?? "";
    lines.push(...cut);
  }
  if (current !== "") lines.push(current);
  return lines;
}

function widthOf(lines: string[]): number {
  return Math.max(...lines.map((line) => textWidth(line)));
}
function channelHeight(count: number): number {
  return count === 0 ? EMPTY_CHANNEL : CHANNEL_TOP + LEVEL_STEP * count;
}

/**
 * A straight arrow runs box to box. Any other leaves its source by the channel under the source's
 * row, runs down the gutter before its target and enters the target's left side. A back arrow goes
 * down to its lane under the whole flow, runs along it and comes up the target's gutter.
 */
function pointsOf(input: ArrowInput): Point[] {
  const { from, target } = input;
  if (input.straight) {
    const straight = [{ x: from.right, y: from.midY }];
    if (input.entryY !== from.midY) {
      straight.push({ x: input.vx, y: from.midY }, { x: input.vx, y: input.entryY });
    }
    straight.push({ x: target.left, y: input.entryY });
    return straight;
  }
  const start = { x: from.centerX, y: from.bottom };
  if (!input.back) {
    return [
      start,
      { x: from.centerX, y: input.lineY },
      { x: input.vx, y: input.lineY },
      { x: input.vx, y: input.entryY },
      { x: target.left, y: input.entryY },
    ];
  }
  return [
    start,
    { x: from.centerX, y: input.lineY },
    { x: input.down, y: input.lineY },
    { x: input.down, y: input.laneY },
    { x: input.up, y: input.laneY },
    { x: input.up, y: input.entryY },
    { x: target.left, y: input.entryY },
  ];
}

function labelOf(input: ArrowInput): Point {
  const { from, target } = input;
  if (input.straight) return { x: (from.right + target.left) / 2, y: from.midY - 6 };
  if (!input.back) return { x: (from.centerX + target.gutter) / 2, y: input.lineY - 4 };
  return { x: (input.down + input.up) / 2, y: input.laneY - 4 };
}

/** The sizes of the boxes and the gaps, the rows and columns they fill, and where each sits in them. */
interface Measure {
  names: string[];
  texts: string[];
  box: number;
  gap: number;
  /** The width a label line may take. */
  labelRoom: number;
  originX: number;
  /** The room right of the last column for the back lanes' outer runs. */
  rightTracks: number;
  cols: number;
  rowCount: number;
  rows: number[];
  columns: number[];
  lefts: number[];
}

interface Layout {
  tops: number[];
  lanesTop: number;
  spots: Spot[];
  /** The x where back lanes turn down on the right: the gutter past the last column. */
  outerX: number;
}

interface ArrowsInput {
  plans: Plan[];
  layout: Layout;
  /** The canvas width the labels are kept inside. */
  width: number;
  gap: number;
}

/** Where each handoff enters its target, and the gutter x of its run down there. */
interface Slot {
  entryY: number;
  vx: number;
}

/** The y of an arrow's channel run and of its lane run, and the y its run leaves its source on. */
interface Line {
  lineY: number;
  laneY: number;
  /** The source's middle when straight, its lane when back, else its channel line. */
  runY: number;
}

function linesOf(input: ArrowsInput): Line[] {
  return input.plans.map((plan) => {
    const from = input.layout.spots[plan.from];
    const lineY = from.bottom + plan.lineAt;
    const laneY = input.layout.lanesTop + plan.laneAt;
    let runY = lineY;
    if (plan.straight) runY = from.midY;
    else if (plan.back) runY = laneY;
    return { lineY, laneY, runY };
  });
}

/**
 * Arrows into one box enter at their own points, spread evenly down its left side. The arrow whose
 * run leaves higher enters higher, so a run coming up from below never crosses a straight run
 * into the same box. A forward arrow that enters higher runs its gutter further left.
 */
interface SlotsInput extends ArrowsInput {
  lines: Line[];
}

function slotsOf(input: SlotsInput): Slot[] {
  const { plans, layout, lines } = input;
  const incoming = new Map<number, number[]>();
  for (const [index, plan] of plans.entries()) {
    incoming.set(plan.target, [...(incoming.get(plan.target) ?? []), index]);
  }
  const slots: Slot[] = plans.map(() => ({ entryY: 0, vx: 0 }));
  for (const [target, indexes] of incoming) {
    const spot = layout.spots[target];
    const count = indexes.length;
    const byLine = [...indexes].sort(
      (first, second) =>
        lines[first].runY - lines[second].runY || plans[first].from - plans[second].from,
    );
    for (const [slot, index] of byLine.entries()) {
      slots[index].entryY = spot.top + (BOX_HEIGHT * (slot + 1)) / (count + 1);
    }
    // The clamp keeps a fan-in inside the gap beside a tight row; place.test.ts fails without it.
    const step = Math.min(LANE_STEP, input.gap / 2 / count);
    const forward = byLine.filter((index) => !plans[index].back);
    forward.sort((first, second) => slots[first].entryY - slots[second].entryY);
    for (const [slot, index] of forward.entries()) {
      slots[index].vx = spot.gutter + step * slot;
    }
  }
  return slots;
}

/** The canvas width the flow is laid out for, in board units. */
export interface PlaceOptions {
  width: number;
}

function measureOf(order: FlowOrder, options: PlaceOptions): Measure {
  const names = [...order.numbered, ...order.apart];
  const texts = names.map((name, index) => {
    const number = index + 1;
    return index < order.numbered.length ? `${number} ${name}` : name;
  });
  let widest = 0;
  for (const text of texts) widest = Math.max(widest, textWidth(text));
  const box = Math.min(BOX_MAX, widest + 2 * BOX_PAD);
  // The widest gap one column can take inside the requested width: MIN_GAP unless the width is tighter.
  const sideTracks = order.back.length === 0 ? 0 : LANE_STEP * (2 * order.back.length - 1);
  const gapFloor = Math.max(0, Math.min(MIN_GAP, options.width - 2 * MARGIN - box - sideTracks));
  // The gap the width leaves beside one column, less the back lanes' tracks; a wider label wraps to fit it.
  const gapRoom = Math.max(
    MIN_GAP,
    options.width - 2 * MARGIN - box - 2 * LANE_STEP * order.back.length,
  );
  const labelRoom = gapRoom - LABEL_PAD;
  let widestLabel = 0;
  for (const handoff of order.forward) {
    const lines = wrapLabel({ text: handoff.event, room: labelRoom });
    widestLabel = Math.max(widestLabel, widthOf(lines));
  }
  const gap = Math.max(gapFloor, widestLabel + LABEL_PAD);
  // Back lanes need room on both sides: the ways up sit left of the first column, the runs down right of the last.
  const leftTracks = LANE_STEP * order.back.length;
  const rightTracks = order.back.length === 0 ? 0 : gap / 2 + LANE_STEP * (order.back.length - 1);
  const originX = MARGIN + gap / 2 + leftTracks;
  const fitting = Math.floor(
    (options.width - 2 * MARGIN - gap / 2 - leftTracks - rightTracks + gap) / (box + gap),
  );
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
  return {
    names,
    texts,
    box,
    gap,
    labelRoom,
    originX,
    rightTracks,
    cols,
    rowCount,
    rows,
    columns,
    lefts,
  };
}

/** Each handoff's ends, and the channel line (or lane) it takes. */
function plansOf(measure: Measure, order: FlowOrder): Plan[] {
  const legs = [
    ...order.forward.map((handoff) => ({ handoff, back: false })),
    ...order.back.map((handoff) => ({ handoff, back: true })),
  ];
  const plans: Plan[] = [];
  for (const leg of legs) {
    const from = measure.names.indexOf(leg.handoff.from);
    const target = measure.names.indexOf(leg.handoff.to);
    const sameRow = measure.rows[from] === measure.rows[target];
    const next = measure.columns[target] === measure.columns[from] + 1;
    const straight = !leg.back && sameRow && next;
    const span = Math.abs(
      measure.lefts[measure.columns[from]] - measure.lefts[measure.columns[target]],
    );
    const number = order.numbered.indexOf(leg.handoff.to) + 1;
    const text = leg.back ? `back to ${number}: ${leg.handoff.event}` : leg.handoff.event;
    const lines = wrapLabel({ text, room: measure.labelRoom });
    plans.push({
      handoff: leg.handoff,
      back: leg.back,
      from,
      target,
      straight,
      level: 0,
      lane: 0,
      span,
      text,
      lines,
      extra: LABEL_LINE * (lines.length - 1),
      lineAt: 0,
      laneAt: 0,
    });
  }
  const channelUse = Array.from({ length: measure.rowCount }, () => 0);
  // A back arrow runs right from its source, so the one whose source lies further left takes the lower channel (the pinned back-over-back counts need this sort).
  const backs = plans.filter((leg) => leg.back);
  backs.sort((first, second) => second.from - first.from);
  const forwards = plans.filter((leg) => !leg.back);
  for (const plan of [...forwards, ...backs]) {
    if (plan.straight) continue;
    const row = measure.rows[plan.from];
    plan.level = channelUse[row];
    channelUse[row] += 1;
  }
  // A deeper lane's way up must lie left of every shallower lane's, so the lanes run from the rightmost target to the leftmost.
  const lanesByTarget = plans.filter((plan) => plan.back);
  lanesByTarget.sort(
    (first, second) =>
      measure.columns[second.target] - measure.columns[first.target] || first.span - second.span,
  );
  for (const plan of lanesByTarget) plan.lane = lanesByTarget.indexOf(plan);
  // Each line or lane sits below the label lines of the ones above it, so no two labels overlap.
  for (const plan of plans) {
    if (plan.straight) continue;
    const row = measure.rows[plan.from];
    const above = plans.filter(
      (other) => !other.straight && measure.rows[other.from] === row && other.level <= plan.level,
    );
    plan.lineAt =
      CHANNEL_TOP +
      LEVEL_STEP * plan.level +
      sumOf({ items: above, value: (other) => other.extra });
  }
  for (const plan of lanesByTarget) {
    const above = lanesByTarget.filter((other) => other.lane <= plan.lane);
    plan.laneAt =
      CHANNEL_TOP + LEVEL_STEP * plan.lane + sumOf({ items: above, value: (other) => other.extra });
  }
  return plans;
}

interface SumOfOptions<T> {
  items: T[];
  value: (item: T) => number;
}

function sumOf<T>(options: SumOfOptions<T>): number {
  return options.items.reduce((sum, item) => sum + options.value(item), 0);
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
    const leaving = plans.filter((plan) => !plan.straight && measure.rows[plan.from] === row);
    tops.push(lanesTop);
    lanesTop +=
      BOX_HEIGHT +
      channelHeight(leaving.length) +
      sumOf({ items: leaving, value: (plan) => plan.extra });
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
  const rightEdge = measure.originX + measure.cols * measure.box + (measure.cols - 1) * measure.gap;
  return { tops, lanesTop, spots, outerX: rightEdge + measure.gap / 2 };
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
  const lines = linesOf(input);
  const slots = slotsOf({ ...input, lines });
  return input.plans.map((plan, index) => {
    const from = input.layout.spots[plan.from];
    const target = input.layout.spots[plan.target];
    const { lineY, laneY } = lines[index];
    // Back lanes nest: a deeper lane runs further out on both sides, so no two of their runs cross.
    const arrow: ArrowInput = {
      handoff: plan.handoff,
      back: plan.back,
      straight: plan.straight,
      text: plan.text,
      from,
      target,
      lineY,
      laneY,
      down: input.layout.outerX + LANE_STEP * plan.lane,
      up: target.gutter - LANE_STEP * (1 + plan.lane),
      entryY: slots[index].entryY,
      vx: slots[index].vx,
    };
    const points = pointsOf(arrow);
    const label = labelOf(arrow);
    // The label stays on the canvas, its left edge first: a label wider than the canvas starts at 0.
    const half = widthOf(plan.lines) / 2;
    const x = Math.max(half, Math.min(label.x, input.width - half));
    // A straight label keeps its first line where a one-line label sits; its other lines run below.
    const y = plan.straight ? label.y + plan.extra : label.y;
    return {
      handoff: plan.handoff,
      back: plan.back,
      text: plan.text,
      lines: plan.lines,
      points,
      path: polyline(points),
      dotGap: dotGapFor(pathLength(points)),
      label: { x, y },
      crossings: [],
    };
  });
}

interface CrossInput {
  first: ReadonlyArray<Point>;
  second: ReadonlyArray<Point>;
}

interface BetweenInput {
  value: number;
  low: number;
  high: number;
}

/** Whether a value lies strictly between two ends, clear of each end by EDGE. */
export function strictlyBetween(input: BetweenInput): boolean {
  const { value, low, high } = input;
  return value > Math.min(low, high) + EDGE && value < Math.max(low, high) - EDGE;
}

interface Corner {
  x: number;
  y: number;
}

interface Run {
  from: Corner;
  to: Corner;
}

/** The straight runs between each pair of consecutive points. */
function runsOf(points: ReadonlyArray<Corner>): Run[] {
  const runs: Run[] = [];
  let previous: Corner | undefined;
  for (const point of points) {
    if (previous) runs.push({ from: previous, to: point });
    previous = point;
  }
  return runs;
}

/** Where a horizontal run of one polyline crosses a vertical run of the other, inside both. */
function crossingsOf(input: CrossInput): Array<{ x: number; y: number }> {
  const found: Array<{ x: number; y: number }> = [];
  for (const run of runsOf(input.first)) {
    for (const other of runsOf(input.second)) {
      const flatRun = run.from.y === run.to.y;
      const flatOther = other.from.y === other.to.y;
      if (flatRun === flatOther) continue;
      const flat = flatRun ? run : other;
      const upright = flatRun ? other : run;
      const x = upright.from.x;
      const y = flat.from.y;
      const acrossFlat = strictlyBetween({ value: x, low: flat.from.x, high: flat.to.x });
      const alongUpright = strictlyBetween({ value: y, low: upright.from.y, high: upright.to.y });
      if (acrossFlat && alongUpright) found.push({ x, y });
    }
  }
  return found;
}

/** Lists each back arrow's crossings with the forward arrows, on both arrows of the pair. */
function markCrossings(arrows: FlowArrow[]): void {
  for (const [index, arrow] of arrows.entries()) {
    for (const other of arrows.slice(index + 1)) {
      if (arrow.back === other.back) continue;
      const found = crossingsOf({ first: arrow.points, second: other.points });
      arrow.crossings.push(...found);
      other.crossings.push(...found);
    }
  }
}

/**
 * Lays the boxes out in rows, numbered boxes first in reading order, rows balanced and as many
 * columns as the width holds. Each arrow takes its own channel line or lane, so labels never overlap.
 */
export function placeFlow(order: FlowOrder, options: PlaceOptions): FlowLayout {
  const measure = measureOf(order, options);
  if (measure.names.length === 0) return { width: 0, height: 0, boxes: [], arrows: [] };
  const plans = plansOf(measure, order);
  const layout = layoutOf({ measure, plans });
  const lastRowBottom = layout.tops[measure.rowCount - 1] + BOX_HEIGHT;
  const rightEdge = measure.originX + measure.cols * measure.box + (measure.cols - 1) * measure.gap;
  const width = rightEdge + measure.rightTracks + MARGIN;
  const arrows = arrowsOf({ plans, layout, width, gap: measure.gap });
  markCrossings(arrows);
  // The canvas ends below the lowest box, channel or back lane any arrow reaches.
  let bottom = lastRowBottom;
  for (const arrow of arrows) {
    for (const point of arrow.points) bottom = Math.max(bottom, point.y);
  }
  return {
    width,
    height: bottom + MARGIN,
    boxes: boxesOf({ measure, order, layout }),
    arrows,
  };
}
