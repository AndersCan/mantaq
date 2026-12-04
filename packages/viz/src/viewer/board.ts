import { dotGapFor, pathLength, textWidth } from "./layout.ts";
import type { EdgeLabel, GraphLabel, NodeLabel, Point } from "@dagrejs/dagre";
import { flowOfBoard, flowOrder } from "./flow/flow.ts";
import type { FlowOrder, Handoff } from "./flow/flow.ts";
import { Graph, layout } from "@dagrejs/dagre";
import { partName, partsOf } from "./parts.ts";
import type { VizMachine } from "../schema.ts";

const PART_HEIGHT = 28;
const PART_PAD = 12;
const PART_GAP = 12;
const BOARD_MARGIN = 12;
const RANK_GAP = 48;
const BACK_LANE_GAP = 24;
const BACK_LANE_STEP = 18;

/** A part's box; x and y are its centre. */
export interface PlacedPart {
  part: string;
  name: string;
  /** The hand-over number, from 1; undefined for a machine with no handoff. */
  order: number | undefined;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One handoff drawn as an arrow; `back` arrows go to a machine earlier in the order. */
export interface PlacedWire {
  from: string;
  to: string;
  event: string;
  /** The arrow's label: the event, or `back to <order>: <event>` for a back handoff. */
  text: string;
  back: boolean;
  path: string;
  points: Point[];
  dotGap: number;
  label: Point;
}

export interface BoardLayout {
  width: number;
  height: number;
  parts: PlacedPart[];
  wires: PlacedWire[];
}

interface Box {
  part: string;
  name: string;
  order: number | undefined;
}

interface Block {
  placed: PlacedPart[];
  wires: PlacedWire[];
  width: number;
  height: number;
}

interface WiredInput {
  boxes: Box[];
  order: FlowOrder;
}

interface WireInput {
  handoff: Handoff;
  text: string;
  back: boolean;
  points: Point[];
}

function polyline(points: ReadonlyArray<Point>): string {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(" ");
}

function boxText(box: Box): string {
  return box.order === undefined ? box.name : `${box.order} ${box.name}`;
}

function boxWidth(text: string): number {
  return Math.ceil(textWidth(text) + 2 * PART_PAD);
}

/** The label sits just above the middle of its arrow. */
function labelAt(points: ReadonlyArray<Point>): Point {
  const middle = points[Math.floor(points.length / 2)] ?? { x: 0, y: 0 };
  return { x: middle.x, y: middle.y - 6 };
}

function wireOf(input: WireInput, label?: Point): PlacedWire {
  return {
    from: input.handoff.from,
    to: input.handoff.to,
    event: input.handoff.event,
    text: input.text,
    back: input.back,
    path: polyline(input.points),
    points: input.points,
    dotGap: dotGapFor(pathLength(input.points)),
    label: label ?? labelAt(input.points),
  };
}

interface BackInput {
  placed: PlacedPart[];
  handoffs: Handoff[];
  numbered: string[];
}

interface BackSpan {
  handoff: Handoff;
  source: PlacedPart;
  target: PlacedPart;
  sourceGutter: number;
  targetGutter: number;
  span: number;
}

/** Half the gap the layout leaves between two ranks: a back arrow runs down it, clear of every box. */
const RANK_GUTTER = RANK_GAP / 2;

/** The left edge of the rank (the boxes sharing `box`'s x) that `box` sits in. */
function rankLeft(placed: PlacedPart[], box: PlacedPart): number {
  let left = Number.POSITIVE_INFINITY;
  for (const other of placed) {
    if (Math.abs(other.x - box.x) < 0.5) left = Math.min(left, other.x - other.width / 2);
  }
  return left;
}

/**
 * A back handoff leaves its source by the gutter on the left of the source's rank, drops to a
 * lane under the whole board, runs along it to the gutter left of the target's rank, rises and
 * enters the target from the left. Shorter spans take the higher lanes.
 */
function backWires(input: BackInput): PlacedWire[] {
  const floor = Math.max(...input.placed.map((box) => box.y + box.height / 2));
  const boxByName = new Map(input.placed.map((box) => [box.name, box]));
  const spans: BackSpan[] = input.handoffs.flatMap((handoff) => {
    const source = boxByName.get(handoff.from);
    const target = boxByName.get(handoff.to);
    if (source === undefined || target === undefined) return [];
    const sourceGutter = rankLeft(input.placed, source) - RANK_GUTTER;
    const targetGutter = rankLeft(input.placed, target) - RANK_GUTTER;
    const span = Math.abs(sourceGutter - targetGutter);
    return [{ handoff, source, target, sourceGutter, targetGutter, span }];
  });
  const byLength = [...spans].sort((first, second) => first.span - second.span);
  return spans.map((back) => {
    const lane = byLength.indexOf(back);
    const laneY = floor + BACK_LANE_GAP + lane * BACK_LANE_STEP;
    const sourceY = back.source.y + 6;
    const targetY = back.target.y + 6;
    const points = [
      { x: back.source.x - back.source.width / 2, y: sourceY },
      { x: back.sourceGutter, y: sourceY },
      { x: back.sourceGutter, y: laneY },
      { x: back.targetGutter, y: laneY },
      { x: back.targetGutter, y: targetY },
      { x: back.target.x - back.target.width / 2, y: targetY },
    ];
    const label = { x: (back.sourceGutter + back.targetGutter) / 2, y: laneY - 5 };
    const target = input.numbered.indexOf(back.handoff.to) + 1;
    const text = `back to ${target}: ${back.handoff.event}`;
    return wireOf({ handoff: back.handoff, text, back: true, points }, label);
  });
}

/** The machines that hand over to each other, placed by their forward handoffs; back handoffs are routed after. */
function wiredBlock(input: WiredInput): Block {
  const { boxes, order } = input;
  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true });
  graph.setGraph({
    rankdir: "LR",
    nodesep: PART_GAP,
    ranksep: RANK_GAP,
    marginx: BOARD_MARGIN,
    marginy: BOARD_MARGIN,
  });
  for (const box of boxes) {
    graph.setNode(box.name, { width: boxWidth(boxText(box)), height: PART_HEIGHT });
  }
  for (const [index, handoff] of order.forward.entries()) {
    graph.setEdge(handoff.from, handoff.to, { width: 0, height: 0 }, String(index));
  }
  layout(graph);
  const placed = boxes.map((box) => {
    const node = graph.node(box.name);
    return {
      part: box.part,
      name: box.name,
      order: box.order,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    };
  });
  const forward = order.forward.map((handoff, index) => {
    const edge = graph.edge({ v: handoff.from, w: handoff.to, name: String(index) });
    return wireOf({ handoff, text: handoff.event, back: false, points: edge.points });
  });
  const back = backWires({ placed, handoffs: order.back, numbered: order.numbered });
  const lanesBottom =
    back.length === 0
      ? 0
      : Math.max(...placed.map((box) => box.y + box.height / 2)) +
        BACK_LANE_GAP +
        (back.length - 1) * BACK_LANE_STEP +
        BOARD_MARGIN;
  return {
    placed,
    wires: [...forward, ...back],
    width: graph.graph().width ?? 0,
    height: Math.max(graph.graph().height ?? 0, lanesBottom),
  };
}

/** One box per part: the machines in hand-over order placed by their handoffs, the rest in rows that fill `width`. */
export function placeBoard(machine: VizMachine, width: number): BoardLayout {
  const order = flowOrder(flowOfBoard(machine));
  const numbers = new Map(order.numbered.map((name, index) => [name, index + 1]));
  const boxes: Box[] = partsOf(machine).map((part) => {
    const name = partName(machine, part);
    return { part, name, order: numbers.get(name) };
  });
  const wired = boxes.filter((box) => box.order !== undefined);
  const loose = boxes.filter((box) => box.order === undefined);
  const block: Block =
    wired.length > 0
      ? wiredBlock({ boxes: wired, order })
      : { placed: [], wires: [], width: 0, height: 0 };
  const placed = new Map(block.placed.map((box) => [box.part, box]));
  const limit = Math.max(width, block.width) - BOARD_MARGIN;
  let top = wired.length > 0 ? block.height + PART_GAP : BOARD_MARGIN;
  let left = BOARD_MARGIN;
  let right = block.width;
  for (const box of loose) {
    const size = boxWidth(boxText(box));
    if (left > BOARD_MARGIN && left + size > limit) {
      left = BOARD_MARGIN;
      top += PART_HEIGHT + PART_GAP;
    }
    placed.set(box.part, {
      part: box.part,
      name: box.name,
      order: undefined,
      x: left + size / 2,
      y: top + PART_HEIGHT / 2,
      width: size,
      height: PART_HEIGHT,
    });
    left += size + PART_GAP;
    right = Math.max(right, left - PART_GAP + BOARD_MARGIN);
  }
  const parts = boxes.flatMap((box) => placed.get(box.part) ?? []);
  const bottom = Math.max(
    block.height,
    ...parts.map((box) => box.y + box.height / 2 + BOARD_MARGIN),
  );
  return { width: right, height: bottom, parts, wires: block.wires };
}
