/** What `@mantaq/inspect` shares with the watch in `@mantaq/viz`: finding a machine's parts and writing them as JSON. Not a public API. */
export { isActor, otherActorsOf, regionActors, withActors } from "./watch/parts/actors.ts";
export type { PathActor, RegionActorsOptions } from "./watch/parts/actors.ts";
export { actorMapsOf } from "./watch/parts/maps.ts";
export type { ActorMapLike, FoundMaps, MapListener } from "./watch/parts/maps.ts";
export { messageOf } from "./watch/parts/message-of.ts";
export { contextJson, jsonOf } from "./watch/parts/parse-json.ts";
export { encodeLiveStep } from "./moves.ts";
export { cleanUp } from "./viewer/viewport/clean-up.ts";
