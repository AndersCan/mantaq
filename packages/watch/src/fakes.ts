import type { ActorMap } from "@mantaq/sugar";

/** An actor map as a sugar version before map events shows it. */
export type OldActorMap = Omit<ActorMap, "on">;

/**
 * The same map without `on`, as sugar shipped it before map events. Each method calls the map's own at call time.
 * Build the machine on the returned object: a watch replaces its methods, so it sees only the calls made through it.
 */
export function withoutEvents(map: ActorMap): OldActorMap {
  return {
    keys: () => map.keys(),
    get: (key) => map.get(key),
    has: (key) => map.has(key),
    spawn: (key) => map.spawn(key),
    ensure: (key) => map.ensure(key),
    kill: (key) => map.kill(key),
    snapshot: (key) => map.snapshot(key),
    send: (key, ...events) => map.send(key, ...events),
    dispose: () => map.dispose(),
    get size(): number {
      return map.size;
    },
  };
}

/** A `defer` a test runs by hand. */
export interface ManualDefer {
  /** Queues `run`; a plain function, so a test passes it on as `later.defer`. */
  defer: (run: () => void) => void;
  /** Runs the queue in order until it is empty, runs queued meanwhile included. */
  flush(): void;
  /** How many runs wait. */
  pending(): number;
}

/** A `defer` that runs nothing until `flush`, so a test of turns stays synchronous. */
export function manualDefer(): ManualDefer {
  const queue: Array<() => void> = [];
  return {
    defer: (run) => {
      queue.push(run);
    },
    flush: () => {
      for (let run = queue.shift(); run !== undefined; run = queue.shift()) run();
    },
    pending: () => queue.length,
  };
}
