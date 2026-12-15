import type { AnyActor } from "@mantaq/core";
import type { VizChild } from "../../schema.ts";
import { isActor } from "../parts/actors.ts";
import type { ActorMapLike } from "../parts/maps.ts";
import type { ObservedPart } from "./part.ts";

/** What following the children of actor maps reports. */
export interface ChildHooks {
  /** A child is followed from now on; `part` is `{ kind: "child", ref: { map, key } }`. */
  joined(actor: AnyActor<unknown>, part: ObservedPart): void;
  /** A followed child left its map. */
  left(child: VizChild): void;
}

/** Whom to tell, and how to follow a map that announces nothing. */
export interface WatchChildrenOptions {
  hooks: ChildHooks;
  /** true: a map without `on` gets its `spawn`, `ensure` and `kill` replaced, so each call is heard (the live driver's choice). Default false: such a map is synced only by `list()`. */
  patchMapsWithoutOn?: boolean;
}

/** The children being followed. */
export interface MapChildren {
  /** The followed children now, after a sync of every map. */
  list(): VizChild[];
  /** Stop following: listeners removed, replaced methods put back. */
  stop(): void;
}

/** A followed child: its map's name in the record, its key and the actor. */
interface Followed {
  mapName: string;
  map: ActorMapLike;
  key: string;
  actor: AnyActor<unknown>;
}

interface FollowedAtOptions {
  name: string;
  key: string;
}

interface SyncKeyOptions {
  name: string;
  map: ActorMapLike;
  key: string;
}

type PatchedMethod = "spawn" | "ensure" | "kill";

interface PatchOptions {
  name: string;
  map: ActorMapLike;
  method: PatchedMethod;
}

/** A map method replaced by a watch, kept so `stop` can put the original back. */
interface Patch {
  map: ActorMapLike;
  method: PatchedMethod;
  original: (key: string) => void;
  replacement: (key: string) => void;
}

const PATCHED_METHODS: PatchedMethod[] = ["spawn", "ensure", "kill"];

/**
 * Follows the children of actor maps and reports joins and leaves through `hooks`.
 * A throwing hook is caught and the sync goes on; `stop` removes the listeners and restores the replaced methods.
 */
export function watchChildren(
  maps: Readonly<Record<string, ActorMapLike>>,
  options: WatchChildrenOptions,
): MapChildren {
  const { hooks, patchMapsWithoutOn = false } = options;
  const followed: Followed[] = [];
  const unsubscribers: Array<() => void> = [];
  const patches: Patch[] = [];
  let stopped = false;

  function tell(report: () => void): void {
    try {
      report();
    } catch (error: unknown) {
      void error;
    }
  }

  function followedAt(at: FollowedAtOptions): Followed | undefined {
    return followed.find((entry) => entry.mapName === at.name && entry.key === at.key);
  }

  function childOf(entry: Followed): VizChild {
    return {
      map: entry.mapName,
      key: entry.key,
      state: `${entry.mapName}.${entry.actor.state.name}`,
    };
  }

  function syncKey(sync: SyncKeyOptions): void {
    if (stopped) return;
    const { name, map, key } = sync;
    const current: unknown = map.get(key);
    const entry = followedAt({ name, key });
    if (entry !== undefined && entry.actor !== current) {
      followed.splice(followed.indexOf(entry), 1);
      const leavingChild = childOf(entry);
      tell(() => {
        hooks.left(leavingChild);
      });
    }
    if (isActor(current) && followedAt({ name, key }) === undefined) {
      followed.push({ mapName: name, map, key, actor: current });
      const part: ObservedPart = { kind: "child", ref: { map: name, key } };
      tell(() => {
        hooks.joined(current, part);
      });
    }
  }

  function syncEvery(): void {
    for (const [name, map] of Object.entries(maps)) {
      for (const key of map.keys()) syncKey({ name, map, key });
    }
  }

  function patch(replace: PatchOptions): void {
    const { name, map, method } = replace;
    const original = map[method];
    function replacement(key: string): void {
      Reflect.apply(original, map, [key]);
      syncKey({ name, map, key });
    }
    map[method] = replacement;
    patches.push({ map, method, original, replacement });
  }

  for (const [name, map] of Object.entries(maps)) {
    if (typeof map.on === "function") {
      function listen(key: string): void {
        syncKey({ name, map, key });
      }
      unsubscribers.push(map.on("spawn", { fn: listen }));
      unsubscribers.push(map.on("remove", { fn: listen }));
    } else if (patchMapsWithoutOn) {
      for (const method of PATCHED_METHODS) patch({ name, map, method });
    }
  }
  syncEvery();

  function list(): VizChild[] {
    if (stopped) return [];
    for (const entry of followed.slice()) {
      syncKey({ name: entry.mapName, map: entry.map, key: entry.key });
    }
    syncEvery();
    const listed: VizChild[] = [];
    for (const [name, map] of Object.entries(maps)) {
      for (const key of map.keys()) {
        const entry = followedAt({ name, key });
        if (entry !== undefined) listed.push(childOf(entry));
      }
    }
    for (const entry of followed) {
      const isListed = listed.some(
        (child) => child.map === entry.mapName && child.key === entry.key,
      );
      if (!isListed) listed.push(childOf(entry));
    }
    return listed;
  }

  function stop(): void {
    if (stopped) return;
    stopped = true;
    for (const unsubscribe of unsubscribers) unsubscribe();
    for (const applied of patches) {
      if (applied.map[applied.method] === applied.replacement) {
        applied.map[applied.method] = applied.original;
      }
    }
  }

  return { list, stop };
}
