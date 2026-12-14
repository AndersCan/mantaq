import type { AnyActor } from "@mantaq/core";
import type { VizLiveState, VizLiveStep, VizRemovedChild } from "@mantaq/viz";
import type { ObservedPart } from "@mantaq/watch";
import { observe } from "@mantaq/watch";
import type { ActorMapLike } from "@mantaq/watch/internal";

/** What a driver session hears from the machine it runs, and what it lends the watch. */
export interface SessionOptions {
  /** The machine's own actor. */
  root: AnyActor<unknown>;
  /** Each entry, as observe reports it. */
  record(entry: VizLiveStep): void;
  /** A part that takes sends is watched: the root, another actor or a map child; never a region. */
  joined(actor: AnyActor<unknown>, part: ObservedPart): void;
  /** What the view shows changed without an entry: an output was filed, or a child left. */
  changed(): void;
  /** The step a child's `since` and `until` name now: the steps taken, plus one while a step runs. */
  count(): number;
  /** The log of the step being taken; an output is filed on its last entry. */
  log: VizLiveStep[];
}

/** Where a session's machine is: the part of `VizLiveState` the watch gives. */
type SessionView = Pick<
  VizLiveState,
  "state" | "regions" | "children" | "removed" | "context" | "payload"
>;

/** A driver session's machine, as watched. */
export interface WatchedSession {
  maps: Readonly<Record<string, ActorMapLike>>;
  actors: Readonly<Record<string, AnyActor<unknown>>>;
  view(): SessionView;
}

/** Watches a driver session's machine with observe, counting steps per map child; `view()` gives where it is now. */
export function watchSession(made: unknown, options: SessionOptions): WatchedSession {
  const sinceOf = new Map<string, number>();
  const removed: VizRemovedChild[] = [];
  let viewing = false;

  function notify(): void {
    if (!viewing) options.changed();
  }

  const madeWithRoot = Object.assign({}, made, { actor: options.root });
  const observed = observe(madeWithRoot, {
    hooks: {
      entry: (entry) => {
        options.record(entry);
      },
      joined: (actor, part) => {
        if (part.kind === "region") return;
        const ref = part.ref;
        const isMapChild = ref !== undefined && "map" in ref;
        if (isMapChild) {
          sinceOf.set(keyOf(ref.map, { key: ref.key }), options.count());
        }
        options.joined(actor, part);
      },
      left: (child) => {
        const id = keyOf(child.map, { key: child.key });
        removed.push({
          map: child.map,
          key: child.key,
          state: child.state,
          since: sinceOf.get(id) ?? options.count(),
          until: options.count(),
        });
        sinceOf.delete(id);
        notify();
      },
      sent: (type) => {
        options.log.at(-1)?.sent.push(type);
        notify();
      },
      changed: () => {},
    },
    patchOldMaps: true,
    replayedErrors: true,
  });

  function view(): SessionView {
    const wasViewing = viewing;
    viewing = true;
    try {
      const where = observed.where();
      const children = where.children.map((child) => ({
        map: child.map,
        key: child.key,
        state: child.state,
        since: sinceOf.get(keyOf(child.map, { key: child.key })) ?? options.count(),
      }));
      return {
        state: where.state,
        regions: where.regions,
        children,
        removed: [...removed],
        context: where.context,
        payload: where.payload,
      };
    } finally {
      viewing = wasViewing;
    }
  }

  return { maps: observed.maps, actors: observed.actors, view };
}

/** Which key of a map a child is kept under. */
interface KeyOfOptions {
  key: string;
}

/** The key a map child is kept under: its map and its key, joined by a NUL. */
function keyOf(map: string, options: KeyOfOptions): string {
  return `${map}\u0000${options.key}`;
}
