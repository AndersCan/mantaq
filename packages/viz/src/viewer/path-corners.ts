import type { Point } from "@dagrejs/dagre";

interface LandingOptions {
  numbers: number[];
  current: Point;
}

/** Where a command lands from the current point, or undefined until it has the numbers it needs. */
function landing(command: string, options: LandingOptions): Point | undefined {
  const { numbers, current } = options;
  const kind = command.toUpperCase();
  // Lowercase measures from the current point; H and V take one number and keep the other coordinate.
  const from = command === kind ? { x: 0, y: 0 } : current;
  const [first, second] = numbers;
  if (first === undefined) return undefined;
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
  let current: Point = { x: 0, y: 0 };
  let subpathStart = current;
  for (const token of tokens) {
    // A command letter starts its own numbers; Z goes back to where its subpath started.
    if (/^[a-z]$/i.test(token)) {
      command = token;
      numbers = [];
      if (token.toUpperCase() === "Z") current = subpathStart;
      continue;
    }
    numbers.push(Number(token));
    const next = landing(command, { numbers, current });
    if (!next) continue;
    // More pairs after M are lines of the same subpath.
    if (command.toUpperCase() === "M") {
      subpathStart = next;
      command = command === "M" ? "L" : "l";
    }
    current = next;
    corners.push(next);
    numbers = [];
  }
  return corners;
}
