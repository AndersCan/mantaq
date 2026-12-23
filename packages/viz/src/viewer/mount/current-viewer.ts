import type { Viewport } from "../viewport/viewport.ts";

/** What a listener on the page reaches on a root: the viewer drawn there now. */
export interface CurrentViewer {
  /** Draws again for a new width. */
  refit(): void;
  /** Closes an open Details, else goes back one level; false when there was nothing to do. */
  escape(): boolean;
  /** The viewport on the canvas drawn now. */
  viewport(): Viewport | undefined;
}

/** The viewer of each root a viewer was ever mounted on; undefined while something else is drawn there. */
const viewers = new WeakMap<HTMLElement, CurrentViewer | undefined>();

/** Makes `viewer` the one page events reach on `root`. True on the first mount there, when the root has no listeners yet. */
export function setCurrentViewer(root: HTMLElement, viewer: CurrentViewer): boolean {
  const isFirst = !viewers.has(root);
  viewers.set(root, viewer);
  return isFirst;
}

export function currentViewerOf(root: HTMLElement): CurrentViewer | undefined {
  return viewers.get(root);
}

/** Something else is drawn on `root` now, so Escape, a resize and the zoom keys reach no viewer there. */
export function clearCurrentViewer(root: HTMLElement): void {
  if (viewers.has(root)) viewers.set(root, undefined);
}
