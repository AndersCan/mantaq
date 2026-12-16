import type { AnyActor } from "@mantaq/core";

/** A part of a machine: its dotted path or name, and its actor. */
export interface PathActor {
  path: string;
  actor: AnyActor<unknown>;
}

/** Where `regionActors` starts the paths it gives. */
export interface RegionActorsOptions {
  /** Put before each path; "" (the default) for the machine's own regions. */
  prefix?: string;
}

const ACTOR_METHODS = ["send", "snapshot", "inject", "on"];

/** A value with the actor methods a watch reads: `send`, `snapshot`, `inject` and `on`. */
export function isActor(value: unknown): value is AnyActor<unknown> {
  if (typeof value !== "object" || value === null) return false;
  return ACTOR_METHODS.every((key) => typeof Reflect.get(value, key) === "function");
}

function byPath(left: PathActor, right: PathActor): number {
  if (left.path === right.path) return 0;
  return left.path < right.path ? -1 : 1;
}

/** Every region actor under `actor`, nested ones included, with its dotted path, sorted by path. */
export function regionActors(
  actor: AnyActor<unknown>,
  options: RegionActorsOptions = {},
): PathActor[] {
  const prefix = options.prefix ?? "";
  const actorsByName: PathActor[] = [];
  for (const [name, region] of Object.entries(actor.regions)) {
    const path = `${prefix}${name}`;
    actorsByName.push({ path, actor: region }, ...regionActors(region, { prefix: `${path}.` }));
  }
  return actorsByName.sort(byPath);
}

/**
 * The other machines a factory returned next to its actor: own enumerable
 * properties except `actor` that are actors, sorted by name. The root, a core
 * region and a property named like a region path are skipped.
 */
export function otherActorsOf(
  made: unknown,
  root: AnyActor<unknown>,
): Record<string, AnyActor<unknown>> {
  if (typeof made !== "object" || made === null) return {};
  const regions = regionActors(root);
  const names = Object.keys(made).sort();
  const found: Record<string, AnyActor<unknown>> = {};
  for (const name of names) {
    const part: unknown = Reflect.get(made, name);
    const isTaken =
      name === "actor" ||
      part === root ||
      regions.some((each) => each.actor === part || each.path === name);
    if (isActor(part) && !isTaken) found[name] = part;
  }
  return found;
}

/** Region actors followed by the other machines the factory returned, each as a path and an actor. */
export function withActors(
  regions: ReadonlyArray<PathActor>,
  actors: Readonly<Record<string, AnyActor<unknown>>>,
): PathActor[] {
  const others = Object.entries(actors).map(([path, part]) => ({ path, actor: part }));
  return [...regions, ...others];
}
