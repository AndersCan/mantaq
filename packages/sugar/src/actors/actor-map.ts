import type { SendableEvent, SendableMap } from "../transitions/broadcast.ts";
import type { Snapshot } from "@mantaq/core";

/**
 * Minimal actor surface the map needs. Real actors satisfy this
 * structurally — tests can substitute tiny fakes.
 */
export interface ActorMapChild {
  snapshot(): Snapshot;
  on(event: "done", listener: { fn: () => void }): () => void;
  send(...events: [event: SendableEvent]): void;
  dispose(): void;
}

/**
 * Keyed registry of one actor type. `spawn(key)` builds a fresh instance via
 * the factory — same actor shape, keyed by id. The factory receives the key.
 *
 * With autoReap enabled, a child that reaches a final state (or dies into
 * `__error`) is removed from the map automatically. Without it, completed
 * children linger until explicitly killed.
 */
export interface ActorMap extends SendableMap<SendableEvent> {
  spawn(key: string): void;
  kill(key: string): void;
  dispose(): void;
  ensure(key: string): void;
  has(key: string): boolean;
  /** The live child for `key`, or undefined. Read it; send through `send(key, …)`. */
  get(key: string): ActorMapChild | undefined;
  keys(): string[];
  snapshot(key: string): Snapshot | undefined;
  readonly size: number;
  /**
   * Hears `spawn` (child stored) and `remove` (child left; disposed once every listener heard it). Returns an
   * unsubscribe. Listeners run in add order; a throwing one is ignored. A change a listener makes is reported after the
   * current one. A listener that refills or disposes during a replace wins. During `dispose`, `spawn` and `ensure` do nothing.
   */
  on(name: "spawn" | "remove", listener: { fn: (key: string) => void }): () => void;
}

interface ReapedOptions {
  child: ActorMapChild;
}

interface ChangeListener {
  fn: (key: string) => void;
}

interface ListenOptions {
  fn: (key: string) => void;
}

/** One reported change; `after` runs once every listener heard it (a removed child is disposed then). */
interface Change {
  name: "spawn" | "remove";
  key: string;
  after?: () => void;
  /** For a replace: the child built in the removed one's place. */
  successor?: ActorMapChild;
}

/**
 * The spawn and remove listeners of one map: each runs in add order, and one that throws stops nothing.
 * Changes are queued: a change made while a delivery runs is delivered after the current one reached every listener.
 */
function changeListeners() {
  const listeners: Record<"spawn" | "remove", Set<ChangeListener>> = {
    spawn: new Set(),
    remove: new Set(),
  };
  const queue: Change[] = [];
  let delivering = false;
  let current: Change | undefined;
  let afterDelivery: (() => void) | undefined;
  function notify(change: Change): void {
    queue.push(change);
    if (!delivering) deliver();
  }
  function deliver(): void {
    delivering = true;
    let failure: { error: unknown } | undefined;
    try {
      let change = queue.shift();
      while (change !== undefined) {
        current = change;
        tell(change);
        current = undefined;
        try {
          change.after?.();
        } catch (error: unknown) {
          failure ??= { error };
        }
        change = queue.shift();
      }
    } finally {
      delivering = false;
      current = undefined;
      const then = afterDelivery;
      afterDelivery = undefined;
      then?.();
    }
    if (failure !== undefined) throw failure.error;
  }
  function tell(change: Change): void {
    for (const listener of Array.from(listeners[change.name])) {
      try {
        listener.fn(change.key);
      } catch (error: unknown) {
        void error;
      }
    }
  }
  function subscribe(name: "spawn" | "remove", options: ListenOptions): () => void {
    const entry: ChangeListener = { fn: options.fn };
    listeners[name].add(entry);
    return () => {
      listeners[name].delete(entry);
    };
  }
  /** Runs `done` now, or during a delivery once the changes queued so far reached every listener. */
  function settle(done: () => void): void {
    if (delivering) {
      afterDelivery = done;
      return;
    }
    done();
  }
  /** The change whose listeners are running now, if any. */
  function hearing(): Change | undefined {
    return current;
  }
  function clear(): void {
    listeners.spawn.clear();
    listeners.remove.clear();
  }
  return { notify, subscribe, clear, settle, hearing };
}

interface RefilledOptions {
  key: string;
  live: ActorMapChild | undefined;
}

/** A remove listener re-spawning `key` while its replace already put the new child there. */
function refilledBy(change: Change | undefined, options: RefilledOptions): boolean {
  if (change?.name !== "remove" || change.key !== options.key) return false;
  return change.successor !== undefined && options.live === change.successor;
}

interface KillEachOptions {
  keys: string[];
  kill: (key: string) => void;
}

/** Runs `kill` on every key and keeps going past a throw; returns the first error, if any. */
function killEach(options: KillEachOptions): { error: unknown } | undefined {
  let failure: { error: unknown } | undefined;
  for (const key of options.keys) {
    try {
      options.kill(key);
    } catch (error: unknown) {
      failure ??= { error };
    }
  }
  return failure;
}

/** How a map treats children that finish. */
export interface ActorMapOptions {
  /** Remove a child when it reaches a final state or dies into `__error`. */
  autoReap?: boolean;
}

export function createActorMap(
  factory: (id: string) => ActorMapChild,
  options: ActorMapOptions = {},
): ActorMap {
  const actors = new Map<string, ActorMapChild>();
  const reapers = new Map<string, () => void>();
  const reap = options.autoReap === true;
  const { notify, subscribe, clear, settle, hearing } = changeListeners();
  let disposing = false;
  let generation = 0;

  function spawn(key: string): void {
    if (disposing || refilledBy(hearing(), { key, live: actors.get(key) })) return;
    const before = generation;
    const removal = kill(key);
    // A listener that disposed the map, or filled the key again, wins.
    if (generation !== before || actors.has(key)) return;
    store(key);
    if (removal !== undefined) removal.successor = actors.get(key);
  }

  function store(key: string): void {
    const child = factory(key);
    actors.set(key, child);
    notify({ name: "spawn", key });
    if (actors.get(key) !== child || !reap) return;
    if (child.snapshot().done) {
      reaped(key, { child });
      return;
    }
    const off = child.on("done", {
      fn: () => {
        off();
        reapers.delete(key);
        if (actors.get(key) === child) reaped(key, { child });
      },
    });
    reapers.set(key, off);
  }

  function reaped(key: string, gone: ReapedOptions): void {
    actors.delete(key);
    notify({ name: "remove", key });
    void Promise.resolve().then(() => gone.child.dispose());
  }

  function kill(key: string): Change | undefined {
    const child = actors.get(key);
    if (child === undefined) return undefined;
    reapers.get(key)?.();
    reapers.delete(key);
    actors.delete(key);
    const change: Change = { name: "remove", key, after: () => child.dispose() };
    notify(change);
    return change;
  }

  /** Tears down the map and every live child, so none keeps running. Idempotent. */
  function dispose(): void {
    disposing = true;
    generation += 1;
    try {
      const failure = killEach({ keys: Array.from(actors.keys()), kill });
      if (failure !== undefined) throw failure.error;
    } finally {
      settle(() => {
        disposing = false;
        clear();
      });
    }
  }

  function ensure(key: string): void {
    if (!actors.has(key)) {
      spawn(key);
    }
  }

  function has(key: string): boolean {
    return actors.has(key);
  }

  function get(key: string): ActorMapChild | undefined {
    return actors.get(key);
  }

  function keys(): string[] {
    return [...actors.keys()];
  }

  function snapshotOf(key: string): Snapshot | undefined {
    return actors.get(key)?.snapshot();
  }

  return {
    on: subscribe,
    spawn,
    kill(key) {
      kill(key);
    },
    dispose,
    ensure,
    has,
    get,
    keys,
    snapshot: snapshotOf,
    send(key, ...events) {
      for (const event of events) {
        actors.get(key)?.send(event);
      }
    },
    get size(): number {
      return actors.size;
    },
  };
}
