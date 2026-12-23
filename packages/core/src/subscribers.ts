import type { ErrorInfo, Snapshot, TransitionInfo } from "./actor-types.ts";
import type { InternalEvent } from "./index.ts";
import { Either } from "@mantaq/utils";

export interface Subscribers<C> {
  seed(snapshot: Snapshot<C>): void;
  addChange(fn: (snapshot: Snapshot<C>, prev: Snapshot<C>) => void): () => void;
  addDone(fn: () => void): () => void;
  addTransition(fn: (info: TransitionInfo) => void): () => void;
  addError(fn: (info: ErrorInfo) => void): () => void;
  addOutput(fn: (event: InternalEvent) => void): () => void;
  emitChange(snapshot: Snapshot<C>): void;
  emitDone(): void;
  emitTransition(info: TransitionInfo): void;
  emitError(info: ErrorInfo): void;
  emitOutput(event: InternalEvent): void;
  clear(): void;
}

/** One subscription. A function subscribed twice is called once per event, until both have ended. */
function subscribe<Fn>(live: Map<Fn, number>, fn: Fn): () => void {
  live.set(fn, (live.get(fn) ?? 0) + 1);
  let held = 1;
  return () => {
    const left = (live.get(fn) ?? 0) - held;
    held = 0;
    if (left > 0) live.set(fn, left);
    else live.delete(fn);
  };
}

export function Subscribers<C>(): Subscribers<C> {
  const change = new Map<(snapshot: Snapshot<C>, prev: Snapshot<C>) => void, number>();
  const done = new Map<() => void, number>();
  const transition = new Map<(info: TransitionInfo) => void, number>();
  const error = new Map<(info: ErrorInfo) => void, number>();
  const output = new Map<(event: InternalEvent) => void, number>();

  let last: Snapshot<C> | undefined;

  /**
   * A subscriber only watches the machine. It never changes it. A throwing
   * subscriber is swallowed so the machine and its callers are unaffected.
   */
  function safe(callback: () => void): void {
    void Either.from(() => (callback(), true));
  }

  return {
    seed(snapshot: Snapshot<C>): void {
      last = snapshot;
    },

    addChange(fn): () => void {
      const unsubscribe = subscribe(change, fn);
      const seeded = last;
      if (seeded) safe(() => fn(seeded, seeded));
      return unsubscribe;
    },

    addDone(fn): () => void {
      return subscribe(done, fn);
    },

    addTransition(fn): () => void {
      return subscribe(transition, fn);
    },

    addError(fn): () => void {
      const unsubscribe = subscribe(error, fn);
      const seeded = last?.error;
      if (seeded) safe(() => fn(seeded));
      return unsubscribe;
    },

    addOutput(fn): () => void {
      return subscribe(output, fn);
    },

    emitChange(snapshot: Snapshot<C>): void {
      const prev = last ?? snapshot;
      last = snapshot;
      for (const callback of change.keys()) {
        // A subscriber that sent an event emitted a newer snapshot to everyone already; stop so no one ends on this older one.
        if (last !== snapshot) break;
        safe(() => callback(snapshot, prev));
      }
    },

    emitDone(): void {
      for (const callback of done.keys()) safe(callback);
    },

    emitTransition(info: TransitionInfo): void {
      for (const callback of transition.keys()) safe(() => callback(info));
    },

    emitError(info: ErrorInfo): void {
      for (const callback of error.keys()) safe(() => callback(info));
    },

    /**
     * Output delivery is machine-facing: a throwing handler must let the
     * actor's safety wrapper route it into the error state, so no swallow
     * here. The actor wraps this call in its own guard.
     */
    emitOutput(event: InternalEvent): void {
      for (const callback of output.keys()) callback(event);
    },

    clear(): void {
      change.clear();
      done.clear();
      transition.clear();
      error.clear();
      output.clear();
    },
  };
}
