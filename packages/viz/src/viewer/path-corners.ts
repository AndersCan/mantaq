import type { Point } from "@dagrejs/dagre";

/** The corners of a path of straight lines (`M0,0 L10,0`), for tests that write a route as its path. */
export function cornersOf(path: string): Point[] {
  // A space after a command letter or around a comma is spacing, not a corner: close it up first.
  const closed = path
    .trim()
    .replace(/\s*,\s*/g, ",")
    .replace(/(^|\s)([MLHVCSQTAZmlhvcsqtaz])\s+/g, "$1$2");
  const parts = closed.split(/\s+/).filter((corner) => corner !== "");
  const corners: Point[] = [];
  for (const corner of parts) {
    const [x = 0, y = 0] = corner.slice(1).split(",").map(Number);
    corners.push({ x, y });
  }
  return corners;
}
