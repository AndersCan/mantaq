/** What `@mantaq/inspect` shares with the watch: finding a machine's parts and writing them as JSON. Not a public API. */
export { isActor, otherActorsOf, regionActors, withActors } from "./parts/actors.ts";
export type { PathActor, RegionActorsOptions } from "./parts/actors.ts";
export { actorMapsOf } from "./parts/maps.ts";
export type { ActorMapLike, FoundMaps, MapListener } from "./parts/maps.ts";
export { messageOf } from "./parts/message-of.ts";
export { contextJson, jsonOf } from "./parts/parse-json.ts";
