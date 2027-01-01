import type { Point } from "@dagrejs/dagre";

/** The corners of a path of straight lines (`M0,0 L10,0`), for tests that write a route as its path. */
export function cornersOf(path: string): Point[] {
  // A token is a command letter, NaN or a number; spaces and commas between them are not corners.
  const tokens = path.match(/NaN|[A-Za-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [];
  const corners: Point[] = [];
  let pending: number[] = [];
  for (const token of tokens) {
    // A command letter starts a new pair; Z closes back to a corner already read, so it adds none.
    if (/^[a-z]$/i.test(token)) {
      pending = [];
      continue;
    }
    pending.push(Number(token));
    if (pending.length === 2) {
      corners.push({ x: pending[0], y: pending[1] });
      pending = [];
    }
  }
  return corners;
}
