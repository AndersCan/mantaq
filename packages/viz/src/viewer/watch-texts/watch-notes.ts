import type { VizLiveState, VizRemovedChild } from "../../schema.ts";
import { localName } from "../compartments.ts";
import type { GoneChild, PickedChild, ViewState } from "../mount/view-state.ts";

/**
 * The Step tab's line about a followed child the app removed (ADR 0007); the reader did not remove it. Returns the
 * new `view.gone`: undefined once the child is live again or the reader follows another, the removal line when the picked child is gone, and
 * `view.gone` unchanged otherwise. `map` and `key` are compared with `===` only, so `__proto__` is an ordinary key.
 */
export function nextGoneChild(
  view: Pick<ViewState, "picked" | "live" | "gone">,
): GoneChild | undefined {
  const { live, picked } = view;
  if (live === null) return view.gone;
  if (picked !== null && !hasChild(live, picked)) {
    const removed = lastRemoved(live, picked);
    if (removed !== undefined) return goneChildOf(removed);
  }
  if (view.gone === undefined) return undefined;
  const followsAnother =
    picked !== null && (picked.map !== view.gone.map || picked.key !== view.gone.key);
  if (followsAnother || hasChild(live, view.gone)) return undefined;
  return view.gone;
}

function hasChild(live: VizLiveState, target: PickedChild): boolean {
  for (const child of live.children) {
    if (child.map === target.map && child.key === target.key) return true;
  }
  return false;
}

function lastRemoved(live: VizLiveState, target: PickedChild): VizRemovedChild | undefined {
  let found: VizRemovedChild | undefined;
  for (const entry of live.removed ?? []) {
    if (entry.map === target.map && entry.key === target.key) found = entry;
  }
  return found;
}

function goneChildOf(removed: VizRemovedChild): GoneChild {
  const text = `${removed.key}, which you followed, is gone; it was last in ${localName(removed.state)}.`;
  return { map: removed.map, key: removed.key, text };
}
