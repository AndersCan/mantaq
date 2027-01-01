import type { Point } from "@dagrejs/dagre";

/** The corners of a path of straight lines (`M0,0 L10,0`), for tests that write a route as its path. */
export function cornersOf(path: string): Point[] {
  // A token is a command letter, NaN or a number; spaces and commas between them are not corners.
  const tokens = path.match(/NaN|[A-Za-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [];
  const corners: Point[] = [];
  let command = "";
  let pending: number[] = [];
  for (const token of tokens) {
    // A command letter starts its own numbers; Z closes back to a corner already read, so it adds none.
    if (/^[a-z]$/i.test(token)) {
      command = token.toUpperCase();
      pending = [];
      continue;
    }
    pending.push(Number(token));
    // H and V take one number, which keeps the current point's other coordinate; the rest take a pair.
    const last = corners.at(-1) ?? { x: 0, y: 0 };
    if (command === "H" && pending.length === 1) {
      corners.push({ x: pending[0], y: last.y });
      pending = [];
    } else if (command === "V" && pending.length === 1) {
      corners.push({ x: last.x, y: pending[0] });
      pending = [];
    } else if (pending.length === 2) {
      corners.push({ x: pending[0], y: pending[1] });
      pending = [];
    }
  }
  return corners;
}
