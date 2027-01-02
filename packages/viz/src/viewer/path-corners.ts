import type { Point } from "@dagrejs/dagre";

const ORIGIN: Point = { x: 0, y: 0 };

interface MoveOptions {
  /** The command letter; lowercase measures from the current point. */
  command: string;
  numbers: number[];
}

/** Where a command goes from the current point; undefined until it has all its numbers. */
function moved(current: Point, options: MoveOptions): Point | undefined {
  const { command, numbers } = options;
  const kind = command.toUpperCase();
  const from = command === kind ? ORIGIN : current;
  const [first, second] = numbers;
  if (first === undefined) return undefined;
  // H and V take one number, which keeps the current point's other coordinate; the rest take a pair.
  if (kind === "H") return { x: from.x + first, y: current.y };
  if (kind === "V") return { x: current.x, y: from.y + first };
  return second === undefined ? undefined : { x: from.x + first, y: from.y + second };
}

/** The corners of a path of straight lines (`M0,0 L10,0`), for tests that write a route as its path. */
export function cornersOf(path: string): Point[] {
  // A token is a command letter, NaN, Infinity or a number; spaces and commas between them are not corners.
  const tokens =
    path.match(/NaN|[+-]?Infinity|[a-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [];
  const corners: Point[] = [];
  let command = "";
  let numbers: number[] = [];
  let current = ORIGIN;
  let subpathStart = ORIGIN;
  for (const token of tokens) {
    // A command letter starts its own numbers; Z goes back to where its subpath started and adds no corner.
    if (/^[a-z]$/i.test(token)) {
      command = token;
      numbers = [];
      if (/z/i.test(token)) current = subpathStart;
      continue;
    }
    numbers.push(Number(token));
    const next = moved(current, { command, numbers });
    if (next === undefined) continue;
    // More pairs after M are lines of the same subpath.
    if (/m/i.test(command)) {
      subpathStart = next;
      command = command === "M" ? "L" : "l";
    }
    current = next;
    corners.push(next);
    numbers = [];
  }
  return corners;
}
