import type { VizChild, VizLiveChild, VizRemovedChild } from "../../schema.ts";

/** The most children a page remembers as gone, per machine: the newest ones. */
export const WATCH_KEPT_REMOVED = 100;

/** A machine's map children as a page that watches it derives them: since when each is there, and which went. */
export interface LiveChildren {
  children: VizLiveChild[];
  removed: VizRemovedChild[];
}

export interface LiveChildrenOptions {
  /** The children the app sent, where each is now. */
  sentChildren: ReadonlyArray<VizChild>;
  /** The page's step count when they were sent. */
  at: number;
}

/**
 * Derives the children after a message from the ones before it, matching a child by its `map` and `key`. The first
 * of a repeated pair in `sentChildren` wins; a child that went is kept in `removed` (only the newest WATCH_KEPT_REMOVED).
 * Returns new arrays and leaves `before` unchanged.
 */
export function liveChildren(before: LiveChildren, options: LiveChildrenOptions): LiveChildren {
  const sinceByChild = new Map<string, number>();
  for (const child of before.children) {
    sinceByChild.set(childIdentity(child), child.since);
  }
  const sentIdentities = new Set<string>();
  const children: VizLiveChild[] = [];
  for (const child of options.sentChildren) {
    const identity = childIdentity(child);
    if (sentIdentities.has(identity)) continue;
    sentIdentities.add(identity);
    children.push({
      map: child.map,
      key: child.key,
      state: child.state,
      since: sinceByChild.get(identity) ?? options.at,
    });
  }
  const removed: VizRemovedChild[] = before.removed.map((entry) => ({ ...entry }));
  for (const child of before.children) {
    if (sentIdentities.has(childIdentity(child))) continue;
    removed.push({
      map: child.map,
      key: child.key,
      state: child.state,
      since: child.since,
      until: options.at,
    });
  }
  return { children, removed: removed.slice(-WATCH_KEPT_REMOVED) };
}

export interface DroppedOldestOptions {
  /** How many of the oldest kept steps were dropped; 0 or more. */
  count: number;
}

/**
 * Moves every step index down by `count` after the oldest `count` kept steps are dropped. Entries whose removal
 * was itself dropped are gone from `removed`. Indexes never go below 0. Returns new arrays and entries.
 */
export function shiftAfterDrop(before: LiveChildren, options: DroppedOldestOptions): LiveChildren {
  const children: VizLiveChild[] = before.children.map((child) => ({
    ...child,
    since: shiftedStep(child.since, options),
  }));
  const removed: VizRemovedChild[] = [];
  for (const entry of before.removed) {
    if (entry.until <= options.count) continue;
    removed.push({
      ...entry,
      since: shiftedStep(entry.since, options),
      until: entry.until - options.count,
    });
  }
  return { children, removed };
}

function childIdentity(child: VizChild): string {
  return JSON.stringify([child.map, child.key]);
}

interface ShiftedStepOptions {
  count: number;
}

function shiftedStep(step: number, options: ShiftedStepOptions): number {
  return Math.max(0, step - options.count);
}
