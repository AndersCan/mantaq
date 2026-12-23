import type { Point } from "@dagrejs/dagre";

/** The corners of a path of straight lines (`M0,0 L10,0`), for tests that write a route as its path. */
export function cornersOf(path: string): Point[] {
  return path.split(" ").map((corner) => {
    const [x = 0, y = 0] = corner.slice(1).split(",").map(Number);
    return { x, y };
  });
}
