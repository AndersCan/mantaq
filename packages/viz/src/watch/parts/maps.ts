/** A spawn or remove listener of an actor map: hears the child's key. */
export interface MapListener {
  fn: (key: string) => void;
}

/** What a watch needs from a sugar actor map. Browser-safe: no node imports. */
export interface ActorMapLike {
  keys(): string[];
  get(key: string): unknown;
  spawn(key: string): void;
  ensure(key: string): void;
  kill(key: string): void;
  snapshot(key: string): unknown;
  dispose(): void;
  /** Hears `spawn` (child stored) and `remove` (child left, not yet disposed); returns an unsubscribe. Missing in sugar versions before map events. */
  on?(name: "spawn" | "remove", listener: MapListener): () => void;
}

/** The actor maps a factory returned, by name, and the names of maps from a sugar version without `get`. */
export interface FoundMaps {
  maps: Record<string, ActorMapLike>;
  mapsWithoutGet: string[];
}

const MAP_METHODS = ["keys", "get", "spawn", "ensure", "kill", "snapshot", "dispose"];
const MAP_WITHOUT_GET_METHODS = ["keys", "spawn", "snapshot", "send"];

function hasFunctions(value: unknown, names: ReadonlyArray<string>): boolean {
  if (typeof value !== "object" || value === null) return false;
  return names.every((name) => typeof Reflect.get(value, name) === "function");
}

function isMapLike(value: unknown): value is ActorMapLike {
  return hasFunctions(value, MAP_METHODS);
}

function isMapWithoutGet(value: unknown): boolean {
  if (!hasFunctions(value, MAP_WITHOUT_GET_METHODS)) return false;
  return !hasFunctions(value, ["get"]);
}

/**
 * The actor maps a factory returned next to its actor: own enumerable
 * properties except `actor`, sorted by name. `mapsWithoutGet` names maps from a sugar
 * version without `get`.
 */
export function actorMapsOf(made: unknown): FoundMaps {
  const found: FoundMaps = { maps: {}, mapsWithoutGet: [] };
  if (typeof made !== "object" || made === null) return found;
  const names = Object.keys(made).sort();
  for (const name of names) {
    const part: unknown = Reflect.get(made, name);
    if (name === "actor") continue;
    if (isMapLike(part)) found.maps[name] = part;
    if (isMapWithoutGet(part)) found.mapsWithoutGet.push(name);
  }
  return found;
}
