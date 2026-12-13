import { createActorMap } from "./actor-map.ts";
import type { ActorMapChild } from "./actor-map.ts";
import type { Snapshot } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

interface FakeChild extends ActorMapChild {
  emitDone(): void;
}

interface FakeChildOptions {
  log: string[];
  done: boolean;
}

interface DoneListener {
  fn: () => void;
}

function fakeChild(name: string, options: FakeChildOptions): FakeChild {
  const doneListeners = new Set<() => void>();
  return {
    snapshot(): Snapshot {
      return { path: ["off"], context: {}, regions: {}, done: options.done };
    },
    on(_event: "done", listener: DoneListener) {
      doneListeners.add(listener.fn);
      return () => {
        doneListeners.delete(listener.fn);
      };
    },
    send() {},
    dispose() {
      options.log.push(`dispose:${name}`);
    },
    emitDone() {
      for (const listener of Array.from(doneListeners)) listener();
    },
  };
}

interface HarnessOptions {
  autoReap?: boolean;
  finalKeys?: string[];
}

function harness(options: HarnessOptions = {}) {
  const autoReap = options.autoReap === true;
  const finalKeys = options.finalKeys ?? [];
  const log: string[] = [];
  const children = new Map<string, FakeChild>();
  const map = createActorMap(
    (key) => {
      log.push(`build:${key}`);
      const child = fakeChild(key, { log, done: finalKeys.includes(key) });
      children.set(key, child);
      return child;
    },
    { autoReap },
  );
  return { map, log, children };
}

describe("ActorMap events", () => {
  test("spawn: called with the key after a new child is stored, so get(key) returns it", () => {
    const { map, children } = harness();
    const seen: Array<ActorMapChild | undefined> = [];
    map.on("spawn", {
      fn: (key) => {
        seen.push(map.get(key));
      },
    });
    map.spawn("a");
    expect(seen).toEqual([children.get("a")]);
  });

  test("remove: called with the key when a child leaves: kill, a spawn that replaces it, an auto-reap, or dispose", async () => {
    // kill: the child is no longer in the map when remove runs
    {
      const { map } = harness();
      const removed: string[] = [];
      const inMap: boolean[] = [];
      map.on("remove", {
        fn: (key) => {
          removed.push(key);
          inMap.push(map.has(key));
        },
      });
      map.spawn("a");
      map.kill("a");
      expect(removed).toEqual(["a"]);
      expect(inMap).toEqual([false]);
    }
    // a spawn that replaces the key
    {
      const { map } = harness();
      const removed: string[] = [];
      map.on("remove", {
        fn: (key) => {
          removed.push(key);
        },
      });
      map.spawn("a");
      map.spawn("a");
      expect(removed).toEqual(["a"]);
    }
    // auto-reap of a child that reaches done
    {
      const { map, children } = harness({ autoReap: true });
      const removed: string[] = [];
      map.on("remove", {
        fn: (key) => {
          removed.push(key);
        },
      });
      map.spawn("a");
      children.get("a")?.emitDone();
      await flush();
      expect(removed).toEqual(["a"]);
    }
    // dispose: one remove per live child
    {
      const { map } = harness();
      const removed: string[] = [];
      map.on("remove", {
        fn: (key) => {
          removed.push(key);
        },
      });
      map.spawn("a");
      map.spawn("b");
      map.dispose();
      expect(removed).toEqual(["a", "b"]);
    }
  });

  test("child is disposed only after every remove listener ran", () => {
    const { map, log } = harness();
    map.on("remove", {
      fn: (key) => {
        log.push(`listener1:${key}`);
      },
    });
    map.on("remove", {
      fn: (key) => {
        log.push(`listener2:${key}`);
      },
    });
    map.spawn("a");
    log.length = 0;
    map.kill("a");
    expect(log).toEqual(["listener1:a", "listener2:a", "dispose:a"]);
  });

  test("replacing a key: remove (old child), the old child disposed, then the new child built and spawn", () => {
    const { map, log } = harness();
    map.on("spawn", {
      fn: (key) => {
        log.push(`spawn:${key}`);
      },
    });
    map.on("remove", {
      fn: (key) => {
        log.push(`remove:${key}`);
      },
    });
    map.spawn("a");
    const before = log.length;
    map.spawn("a");
    expect(log.slice(before)).toEqual(["remove:a", "dispose:a", "build:a", "spawn:a"]);
  });

  test("autoReap and a child that is already final when spawned: spawn, then remove, both synchronously", () => {
    const { map, log } = harness({ autoReap: true, finalKeys: ["a"] });
    map.on("spawn", {
      fn: (key) => {
        log.push(`spawn:${key}`);
      },
    });
    map.on("remove", {
      fn: (key) => {
        log.push(`remove:${key}`);
      },
    });
    map.spawn("a");
    expect(log.filter((entry) => entry.startsWith("spawn") || entry.startsWith("remove"))).toEqual([
      "spawn:a",
      "remove:a",
    ]);
  });

  test("auto-reap remove synchronous, dispose a microtask later", async () => {
    const { map, log, children } = harness({ autoReap: true });
    map.on("remove", {
      fn: (key) => {
        log.push(`remove:${key}`);
      },
    });
    map.spawn("a");
    const before = log.length;
    children.get("a")?.emitDone();
    expect(log.slice(before)).toEqual(["remove:a"]);
    await Promise.resolve();
    expect(log.slice(before)).toEqual(["remove:a", "dispose:a"]);
  });

  test("listeners run in the order they were added", () => {
    const { map } = harness();
    const order: string[] = [];
    map.on("spawn", {
      fn: (key) => {
        order.push(`first:${key}`);
      },
    });
    map.on("spawn", {
      fn: (key) => {
        order.push(`second:${key}`);
      },
    });
    map.spawn("a");
    expect(order).toEqual(["first:a", "second:a"]);
  });

  test("dispose drops listeners afterwards", () => {
    const { map } = harness();
    const seen: string[] = [];
    map.on("spawn", {
      fn: (key) => {
        seen.push(`spawn:${key}`);
      },
    });
    map.on("remove", {
      fn: (key) => {
        seen.push(`remove:${key}`);
      },
    });
    map.spawn("a");
    map.dispose();
    expect(seen).toEqual(["spawn:a", "remove:a"]);
    map.spawn("b");
    map.kill("b");
    expect(seen).toEqual(["spawn:a", "remove:a"]);
  });

  test("listeners of a change are snapshotted at its start: one removed during the calls is still called for that change", () => {
    const { map } = harness();
    const hits: string[] = [];
    map.on("remove", {
      fn: (key) => {
        hits.push(`A:${key}`);
        offB();
      },
    });
    const offB = map.on("remove", {
      fn: (key) => {
        hits.push(`B:${key}`);
      },
    });
    map.spawn("a");
    map.spawn("c");
    map.kill("a");
    expect(hits).toEqual(["A:a", "B:a"]);
    map.kill("c");
    expect(hits).toEqual(["A:a", "B:a", "A:c"]);
  });

  test("dispose: one remove per live child, in key insertion order", () => {
    const { map } = harness();
    const removed: string[] = [];
    map.on("remove", {
      fn: (key) => {
        removed.push(key);
      },
    });
    map.spawn("b");
    map.spawn("a");
    map.spawn("c");
    map.dispose();
    expect(removed).toEqual(["b", "a", "c"]);
  });

  test("kill of a missing key and ensure of a present key: no call", () => {
    const { map } = harness();
    const calls: string[] = [];
    map.on("spawn", {
      fn: (key) => {
        calls.push(`spawn:${key}`);
      },
    });
    map.on("remove", {
      fn: (key) => {
        calls.push(`remove:${key}`);
      },
    });
    map.kill("missing");
    expect(calls).toEqual([]);
    map.spawn("a");
    const before = calls.length;
    map.ensure("a");
    expect(calls.length).toBe(before);
    expect(calls).toEqual(["spawn:a"]);
  });

  test("a listener that throws: its error is swallowed and the others and the map go on: the others and the map go on", () => {
    const { map } = harness();
    const spawned: string[] = [];
    const removed: string[] = [];
    map.on("spawn", {
      fn: () => {
        JSON.parse("{");
      },
    });
    map.on("spawn", {
      fn: (key) => {
        spawned.push(key);
      },
    });
    map.on("remove", {
      fn: () => {
        JSON.parse("{");
      },
    });
    map.on("remove", {
      fn: (key) => {
        removed.push(key);
      },
    });
    expect(() => map.spawn("a")).not.toThrow();
    expect(spawned).toEqual(["a"]);
    expect(map.has("a")).toBe(true);
    expect(() => map.kill("a")).not.toThrow();
    expect(removed).toEqual(["a"]);
    expect(map.has("a")).toBe(false);
    map.spawn("b");
    expect(map.has("b")).toBe(true);
  });

  test("listeners added during a call are not called for that change", () => {
    const { map } = harness();
    const late: string[] = [];
    map.on("spawn", {
      fn: (key) => {
        if (key === "a") {
          map.on("spawn", {
            fn: (k) => {
              late.push(`spawn:${k}`);
            },
          });
        }
      },
    });
    map.on("remove", {
      fn: (key) => {
        if (key === "a") {
          map.on("remove", {
            fn: (k) => {
              late.push(`remove:${k}`);
            },
          });
        }
      },
    });
    map.spawn("a");
    expect(late).toEqual([]);
    map.kill("a");
    expect(late).toEqual([]);
    map.spawn("b");
    expect(late).toEqual(["spawn:b"]);
    map.kill("b");
    expect(late).toEqual(["spawn:b", "remove:b"]);
  });

  test("returns a function that stops listening; calling it again does nothing", () => {
    const { map } = harness();
    const hits: string[] = [];
    const offSpawn = map.on("spawn", {
      fn: (key) => {
        hits.push(`first:${key}`);
      },
    });
    map.on("spawn", {
      fn: (key) => {
        hits.push(`second:${key}`);
      },
    });
    offSpawn();
    map.spawn("a");
    expect(hits).toEqual(["second:a"]);
    expect(() => offSpawn()).not.toThrow();
    map.spawn("b");
    expect(hits).toEqual(["second:a", "second:b"]);

    const removed: string[] = [];
    const offRemove = map.on("remove", {
      fn: (key) => {
        removed.push(key);
      },
    });
    offRemove();
    map.kill("a");
    offRemove();
    expect(removed).toEqual([]);
  });
});
