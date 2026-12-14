import type { AnyActor } from "@mantaq/core";
import type { VizActorState, VizChild, VizJson, VizLiveStep } from "@mantaq/viz";
import { otherActorsOf, regionActors } from "../parts/actors.ts";
import { contextJson } from "../parts/parse-json.ts";
import { type ActorMapLike, actorMapsOf } from "../parts/maps.ts";
import { watchChildren } from "./children.ts";
import { type ContextReader, type ObservedPart, watchPart } from "./part.ts";
import { whereOf } from "./where.ts";

/** One observed part: its actor, what it is, and the last state reported for it. */
interface Watched {
  actor: AnyActor<unknown>;
  part: ObservedPart;
  prefix: string;
  lastState: string;
  leaving: boolean;
  stopPart: () => void;
}

const NO_CONTEXT: VizJson = JSON.parse("null");

/** What a factory returned: the machine's actor, and beside it any other actors and actor maps. */
export interface Made {
  actor: AnyActor<unknown>;
}

/** What observing a running machine reports. Each runs at once, inside the core or map listener that heard it. */
export interface ObserveHooks {
  /** A transition or an error of any part, as a step entry (watchPart, part.ts). */
  entry(entry: VizLiveStep): void;
  /** A part is watched from now on. */
  joined(actor: AnyActor<unknown>, part: ObservedPart): void;
  /** A map child left its map (watchChildren, children.ts). */
  left(child: VizChild): void;
  /** The root sent an output. */
  sent(type: string): void;
  /** Core's `change` of a part. */
  changed(): void;
}

/** Whom to tell, and the choices only some callers make. */
export interface ObserveOptions {
  hooks: ObserveHooks;
  /** Gives the root's context in entries and in `where()`. Default `(root) => contextJson(root) ?? null` (parts/parse-json.ts). */
  context?: ContextReader;
  /** Passed to watchChildren (children.ts); default false. */
  patchOldMaps?: boolean;
  /** Passed to watchPart (part.ts) for every part; default false. */
  replayedErrors?: boolean;
}

/** A machine being observed. */
export interface Observed {
  /** The actor maps beside the actor, by name (actorMapsOf, parts/maps.ts). */
  maps: Readonly<Record<string, ActorMapLike>>;
  /** The other actors beside the actor, by name (otherActorsOf, parts/actors.ts). */
  actors: Readonly<Record<string, AnyActor<unknown>>>;
  /** Where the machine is now. */
  where(): VizActorState;
  /** Stop observing; the actors and maps are not disposed. */
  stop(): void;
}

/**
 * Watches a running machine and reports entries, changes, joins and leaves through `options.hooks`; `stop` removes
 * the listeners. A throw from `joined` is caught where it runs. A leaving child gets `left` first, then its listeners
 * are removed, at once or after its next entry.
 */
export function observe(made: Made, options: ObserveOptions): Observed {
  const { hooks } = options;
  const readContext: ContextReader = options.context ?? defaultContext;
  const root = made.actor;
  const watched: Watched[] = [];
  let stopped = false;

  function watch(actor: AnyActor<unknown>, part: ObservedPart): void {
    const prefix = prefixOf(part);
    const record: Watched = {
      actor,
      part,
      prefix,
      lastState: prefix + actor.state.name,
      leaving: false,
      stopPart: noop,
    };
    watched.push(record);
    record.stopPart = watchPart(actor, {
      root,
      part,
      hooks: {
        entry(step) {
          record.lastState = step.to;
          hooks.entry(step);
          if (record.leaving) drop(record);
        },
        changed() {
          hooks.changed();
        },
      },
      context: readContext,
      replayedErrors: options.replayedErrors ?? false,
    });
  }

  function attach(actor: AnyActor<unknown>, part: ObservedPart): void {
    watch(actor, part);
    tell(() => {
      hooks.joined(actor, part);
    });
  }

  function drop(record: Watched): void {
    if (!watched.includes(record)) return;
    record.stopPart();
    watched.splice(watched.indexOf(record), 1);
  }

  function leave(child: VizChild): void {
    const record = watched.find((each) => isRecordOf(each, child) && !each.leaving);
    try {
      hooks.left(child);
    } finally {
      if (record !== undefined) {
        record.leaving = true;
        if (record.lastState === record.prefix + record.actor.state.name) drop(record);
      }
    }
  }

  attach(root, { kind: "root" });
  for (const { path, actor } of regionActors(root)) {
    attach(actor, { kind: "region", ref: { region: path } });
  }
  const others = otherActorsOf(made, root);
  for (const [name, actor] of Object.entries(others)) {
    attach(actor, { kind: "actor", ref: { region: name } });
  }
  const { maps } = actorMapsOf(made);
  const children = watchChildren(maps, {
    hooks: {
      joined: attach,
      left: leave,
    },
    patchOldMaps: options.patchOldMaps ?? false,
  });
  const unsubscribeOutput = root.on("output", {
    fn: (event) => {
      tell(() => {
        hooks.sent(event.type);
      });
    },
  });

  return {
    maps,
    actors: others,
    where() {
      return whereOf(root, { actors: others, children: children.list(), context: readContext });
    },
    stop() {
      if (stopped) return;
      stopped = true;
      unsubscribeOutput();
      for (const record of watched.splice(0)) record.stopPart();
      children.stop();
    },
  };
}

function defaultContext(root: AnyActor<unknown>): VizJson {
  return contextJson(root) ?? NO_CONTEXT;
}

function noop(): void {}

/** A throwing hook is caught, as watchChildren does, so the report goes on. */
function tell(report: () => void): void {
  try {
    report();
  } catch (error: unknown) {
    void error;
  }
}

/** "" for the root; `<name>.` for a region, another actor, or a child map. */
function prefixOf(part: ObservedPart): string {
  if (part.ref === undefined) return "";
  return "region" in part.ref ? `${part.ref.region}.` : `${part.ref.map}.`;
}

/** Whether a watched part is the map child `child` names. */
function isRecordOf(record: Watched, child: VizChild): boolean {
  const ref = record.part.ref;
  return ref !== undefined && "map" in ref && ref.map === child.map && ref.key === child.key;
}
