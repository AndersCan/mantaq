import type { AnyActor } from "@mantaq/core";
import type { VizActorState, VizChild, VizJson } from "../../schema.ts";
import { regionActors, withActors } from "../parts/actors.ts";
import { jsonOf } from "../parts/parse-json.ts";
import type { ContextReader } from "./part.ts";

/** What besides the root a view of a machine reads. */
export interface WhereOptions {
  /** The other actors the factory returned, by name. */
  actors: Readonly<Record<string, AnyActor<unknown>>>;
  /** The map children, as they are to be shown. */
  children: ReadonlyArray<VizChild>;
  /** Gives the view's `context`. */
  context: ContextReader;
}

/**
 * Reads where a machine is now from its root, changing nothing. Regions and other actors are listed by path;
 * an other actor wins a name clash. A throw from `options.context` reaches the caller.
 */
export function whereOf(root: AnyActor<unknown>, options: WhereOptions): VizActorState {
  const regions: Record<string, string> = {};
  for (const { path, actor } of withActors(regionActors(root), options.actors)) {
    regions[path] = `${path}.${actor.state.name}`;
  }
  const children: VizChild[] = [];
  for (const child of options.children) {
    children.push({ map: child.map, key: child.key, state: child.state });
  }
  return {
    state: root.state.name,
    regions,
    children,
    context: options.context(root),
    payload: jsonOf(root.snapshot().payload) ?? NO_PAYLOAD,
  };
}

const NO_PAYLOAD: VizJson = JSON.parse("null");
