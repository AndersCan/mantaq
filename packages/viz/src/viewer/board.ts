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
interface PlacedWire {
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

function wireOf(input: WireInput): PlacedWire {
  return {
    from: input.handoff.from,
    to: input.handoff.to,
    event: input.handoff.event,
    text: input.text,
    back: input.back,
    path: polyline(input.points),
    points: input.points,
    dotGap: dotGapFor(pathLength(input.points)),
    label: labelAt(input.points),
  };
}

/** The machines that hand over to each other, placed by their handoffs, back handoffs included. */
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
  const handoffs = [...order.forward, ...order.back];
  for (const [index, handoff] of handoffs.entries()) {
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
  const wires = handoffs.map((handoff, index) => {
    const edge = graph.edge({ v: handoff.from, w: handoff.to, name: String(index) });
    const back = index >= order.forward.length;
    const target = order.numbered.indexOf(handoff.to) + 1;
    const backText = `back to ${target}: ${handoff.event}`;
    return wireOf({
      handoff,
      text: back ? backText : handoff.event,
      back,
      points: edge.points,
    });
  });
  const blockHeight = graph.graph().height ?? 0;
  return {
    placed,
    wires,
    width: graph.graph().width ?? 0,
    height: blockHeight,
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
