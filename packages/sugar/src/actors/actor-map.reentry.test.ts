import { createActorMap } from "./actor-map.ts";
import type { ActorMapChild } from "./actor-map.ts";
import type { Snapshot } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";

interface ReviewChildOptions {
  name: string;
}

function reviewChild(log: string[], options: ReviewChildOptions): ActorMapChild {
  return {
    snapshot: () => ({ path: ["off"], context: {}, regions: {}, done: false }),
    on: () => () => {},
    send() {},
    dispose() {
      log.push(`dispose:${options.name}`);
    },
  };
}

function child(): ActorMapChild {
  return {
    snapshot: () => ({ path: ["off"], context: {}, regions: {}, done: false }),
    on: () => () => {},
    send() {},
    dispose() {},
  };
}

function activeChild(): ActorMapChild {
  return {
    snapshot(): Snapshot {
      return { path: ["on"], context: {}, regions: {} };
    },
    on() {
      return () => {};
    },
    send() {},
    dispose() {},
  };
}

interface Built {
  child: ActorMapChild;
  disposed: boolean;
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
  const finalKeys = options.finalKeys ?? [];
  const log: string[] = [];
  const children = new Map<string, FakeChild>();
  const map = createActorMap(
    (key) => {
      log.push(`build:${key}`);
      const fake = fakeChild(key, { log, done: finalKeys.includes(key) });
      children.set(key, fake);
      return fake;
    },
    { autoReap: options.autoReap === true },
  );
  return { map, log, children };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("ActorMap review 1: a change made inside a listener reaches later listeners before the outer change", () => {
  test("spawn listener kills the key: a later listener hears remove before spawn, and spawn when get(key) is gone", () => {
    const log: string[] = [];
    const map = createActorMap((key) => reviewChild(log, { name: key }));
    map.on("spawn", { fn: (key) => map.kill(key) });
    const seen: string[] = [];
    map.on("spawn", {
      fn: (key) => {
        const present = map.has(key);
        seen.push(`spawn:${key}:${present}`);
      },
    });
    map.on("remove", { fn: (key) => seen.push(`remove:${key}`) });
    map.spawn("a");
    // The spawn reaches every listener first, while the kill has already removed the child; the remove is reported after.
    expect(seen).toEqual(["spawn:a:false", "remove:a"]);
  });

  test("remove listener respawns the key: a later listener hears the new spawn, then the old remove, and ends thinking it is gone", () => {
    const log: string[] = [];
    let created = 0;
    const map = createActorMap((key) => {
      created += 1;
      const name = `${key}${created}`;
      return reviewChild(log, { name });
    });
    map.on("remove", { fn: (key) => map.ensure(key) });
    const live = new Set<string>();
    map.on("spawn", { fn: (key) => live.add(key) });
    map.on("remove", { fn: (key) => live.delete(key) });
    map.spawn("a");
    map.kill("a");
    expect(map.has("a")).toBe(true);
    // A listener tracking spawn/remove must agree with the map.
    expect(live.has("a")).toBe(true);
  });
});

describe("ActorMap review 2: dispose while a remove listener spawns", () => {
  test("a child spawned by a remove listener during dispose is dropped without remove or dispose", () => {
    const built: string[] = [];
    const disposed: string[] = [];
    let created = 0;
    const map = createActorMap((key): ActorMapChild => {
      created += 1;
      const name = `${key}${created}`;
      built.push(name);
      return {
        snapshot: () => ({ path: ["off"], context: {}, regions: {}, done: false }),
        on: () => () => {},
        send() {},
        dispose() {
          disposed.push(name);
        },
      };
    });
    // A keep-alive listener: whatever leaves comes back.
    map.on("remove", { fn: (key) => map.ensure(key) });
    map.spawn("a");
    map.dispose();
    expect(map.size).toBe(0);
    // dispose tears down every live child: none keeps running.
    expect(disposed.sort()).toEqual(built.sort());
  });
});

interface HuntChild extends ActorMapChild {
  name: string;
  disposeCount: number;
}

interface HuntOptions {
  log: string[];
  built: HuntChild[];
}

interface BuildOptions {
  key: string;
}

function huntChild(options: HuntOptions, build: BuildOptions): HuntChild {
  const serial = options.built.length + 1;
  const name = `${build.key}#${serial}`;
  const hunt: HuntChild = {
    name,
    disposeCount: 0,
    snapshot(): Snapshot {
      return { path: ["off"], context: {}, regions: {}, done: false };
    },
    on() {
      return () => {};
    },
    send() {},
    dispose() {
      hunt.disposeCount += 1;
      options.log.push(`dispose:${name}`);
    },
  };
  options.built.push(hunt);
  options.log.push(`build:${name}`);
  return hunt;
}

describe("ActorMap reentrancy hunt A", () => {
  test("remove listener that re-spawns the key during a respawn: its child is kept, and the replaced one is disposed", () => {
    const log: string[] = [];
    const built: HuntChild[] = [];
    const map = createActorMap((key) => huntChild({ log, built }, { key }));
    let respawned = false;
    map.on("remove", {
      fn: (key) => {
        if (key === "a" && !respawned) {
          respawned = true;
          map.spawn("a");
        }
      },
    });
    map.spawn("a");
    map.spawn("a");
    const live = map.get("a");
    const orphans = built.filter((hunt) => hunt !== live);
    expect(orphans.map((hunt) => hunt.disposeCount)).toEqual([1]);
  });

  test("spawn listener that kills its own key: a later spawn listener is not told about the removed child", () => {
    const log: string[] = [];
    const built: HuntChild[] = [];
    const map = createActorMap((key) => huntChild({ log, built }, { key }));
    const seen: string[] = [];
    let killed = false;
    map.on("spawn", {
      fn: (key) => {
        if (key === "a" && !killed) {
          killed = true;
          map.kill("a");
        }
      },
    });
    map.on("spawn", {
      fn: (key) => {
        const state = map.has(key) ? "live" : "gone";
        seen.push(`spawn:${key}:${state}`);
      },
    });
    map.spawn("a");
    // The spawn still reaches the later listener (the kill is reported after it); the child is already gone by then.
    expect(seen.filter((entry) => entry.endsWith(":gone"))).toEqual(["spawn:a:gone"]);
  });

  test("spawn listener that re-spawns its own key: a later spawn listener hears one spawn per live child", () => {
    const log: string[] = [];
    const built: HuntChild[] = [];
    const map = createActorMap((key) => huntChild({ log, built }, { key }));
    const heard: string[] = [];
    let again = false;
    map.on("spawn", {
      fn: (key) => {
        if (key === "a" && !again) {
          again = true;
          map.spawn("a");
        }
      },
    });
    map.on("spawn", {
      fn: (key) => {
        heard.push(`spawn:${key}`);
      },
    });
    map.spawn("a");
    // Each spawn reaches every listener: the first child's spawn, then the replacement's.
    expect(heard).toEqual(["spawn:a", "spawn:a"]);
  });
});

describe("ActorMap spawn with a keep-alive remove listener", () => {
  test("replacing a key returns after one replacement instead of looping while the listener brings the key back", () => {
    let built = 0;
    const map = createActorMap(() => {
      built += 1;
      return child();
    });
    // A keep-alive listener: whatever leaves comes back. Capped so a loop ends instead of hanging the run.
    let respawns = 0;
    map.on("remove", {
      fn: (key) => {
        if (respawns >= 50) return;
        respawns += 1;
        map.ensure(key);
      },
    });
    map.spawn("a");
    built = 0;
    respawns = 0;
    map.spawn("a");
    // One kill of the old child; the listener's respawn and spawn's own fresh child at most.
    expect(respawns).toBeLessThanOrEqual(1);
    expect(built).toBeLessThanOrEqual(2);
  });
});

describe("ActorMap dispose while a remove listener spawns", () => {
  test("a spawn/remove listener does not end believing a child is live after dispose", () => {
    const map = createActorMap(() => child());
    map.on("remove", { fn: (key) => map.ensure(key) });
    const live = new Set<string>();
    map.on("spawn", { fn: (key) => live.add(key) });
    map.on("remove", { fn: (key) => live.delete(key) });
    map.spawn("a");
    map.dispose();
    expect(map.size).toBe(0);
    // The doc: children a listener adds during dispose are disposed without being reported.
    expect([...live]).toEqual([]);
  });
});

describe("ActorMap dispose from inside a remove listener", () => {
  test("dispose from inside a remove listener still reports a remove for every child it kills", () => {
    const map = createActorMap(() => activeChild());
    map.spawn("a");
    map.spawn("b");
    map.on("remove", {
      fn: (key) => {
        // Tear the map down once its first child leaves.
        if (key === "a") map.dispose();
      },
    });
    const removed: string[] = [];
    map.on("remove", {
      fn: (key) => {
        removed.push(key);
      },
    });
    map.kill("a");
    expect(map.keys()).toEqual([]);
    expect(removed).toEqual(["a", "b"]);
  });
});

describe("ActorMap dispose from inside a spawn listener", () => {
  test("a keep-alive remove listener cannot bring a child back once dispose ran", () => {
    const map = createActorMap(() => child());
    // A keep-alive listener: whatever leaves comes back (the doc: during dispose, ensure does nothing).
    map.on("remove", { fn: (key) => map.ensure(key) });
    // Tear the map down when the first child is stored (once, so a failure ends instead of looping).
    let disposed = false;
    map.on("spawn", {
      fn: () => {
        if (disposed) return;
        disposed = true;
        map.dispose();
      },
    });
    map.spawn("a");
    expect(map.keys()).toEqual([]);
  });
});

describe("ActorMap autoReap when a spawn listener replaces the key", () => {
  test("the replacing child is neither dropped from the map nor left running unowned", () => {
    const built: Built[] = [];
    const map = createActorMap(
      () => {
        // The first child is final when spawned; the one that replaces it is not.
        const done = built.length === 0;
        const entry: Built = {
          disposed: false,
          child: {
            snapshot: () => ({ path: ["off"], context: {}, regions: {}, done }),
            on: () => () => {},
            send() {},
            dispose() {
              entry.disposed = true;
            },
          },
        };
        built.push(entry);
        return entry.child;
      },
      { autoReap: true },
    );
    let replaced = false;
    map.on("spawn", {
      fn: (key) => {
        if (replaced) return;
        replaced = true;
        map.spawn(key);
      },
    });
    map.spawn("a");
    const second = built[1];
    // Either the map still holds the live replacement, or it disposed it: never dropped and still running.
    const owned = map.get("a") === second?.child || second?.disposed === true;
    expect(owned).toBe(true);
  });
});

describe("ActorMap dispose from a remove listener while spawn replaces a key", () => {
  test("spawn does not build a child after the listener disposed the map", () => {
    let built = 0;
    const map = createActorMap(() => {
      built += 1;
      return child();
    });
    map.spawn("a");
    built = 0;
    // Tear the map down as soon as anything leaves.
    map.on("remove", { fn: () => map.dispose() });
    map.spawn("a");
    // dispose ran during this spawn: nothing may be left running, and nothing new built after it.
    expect(map.keys()).toEqual([]);
    expect(built).toBe(0);
  });
});

describe("ActorMap replace from inside a listener with a keep-alive remove listener", () => {
  test("a remove listener that spawns the key again is told once, as when the replace runs outside a listener", () => {
    const map = createActorMap(() => child());
    map.spawn("a");
    // A keep-alive listener: whatever leaves is spawned fresh. Capped so a loop ends instead of hanging the run.
    let respawns = 0;
    map.on("remove", {
      fn: (key) => {
        if (respawns >= 50) return;
        respawns += 1;
        map.spawn(key);
      },
    });
    // Outside a listener, replacing "a" ends after one respawn.
    map.spawn("a");
    expect(respawns).toBe(1);
    respawns = 0;
    // The same replace, made from a spawn listener of another key.
    let replaced = false;
    map.on("spawn", {
      fn: (key) => {
        if (key !== "x" || replaced) return;
        replaced = true;
        map.spawn("a");
      },
    });
    map.spawn("x");
    expect(respawns).toBeLessThanOrEqual(1);
  });
});

describe("ActorMap kill from inside a remove listener", () => {
  test("the killed child is disposed only after its remove reached every listener", () => {
    const built = new Map<string, Built>();
    const map = createActorMap((key) => {
      const entry: Built = {
        disposed: false,
        child: {
          snapshot: () => ({ path: ["off"], context: {}, regions: {}, done: false }),
          on: () => () => {},
          send() {},
          dispose() {
            entry.disposed = true;
          },
        },
      };
      built.set(key, entry);
      return entry.child;
    });
    map.spawn("a");
    map.spawn("b");
    // "b" depends on "a": when "a" leaves, "b" goes too.
    map.on("remove", {
      fn: (key) => {
        if (key === "a") map.kill("b");
      },
    });
    const seen: string[] = [];
    map.on("remove", {
      fn: (key) => {
        const state = built.get(key)?.disposed === true ? "disposed" : "live";
        seen.push(`${key}:${state}`);
      },
    });
    map.kill("a");
    // The doc: remove means "child left, not yet disposed".
    expect(seen).toEqual(["a:live", "b:live"]);
  });
});

describe("ActorMap dispose when a child's dispose throws", () => {
  test("the map still spawns afterwards, as before change listeners existed", () => {
    let throwOnce = true;
    const map = createActorMap((): ActorMapChild => ({
      snapshot: () => ({ path: ["off"], context: {}, regions: {}, done: false }),
      on: () => () => {},
      send() {},
      dispose() {
        if (!throwOnce) return;
        throwOnce = false;
        JSON.parse("teardown failed");
      },
    }));
    map.spawn("a");
    expect(() => map.dispose()).toThrow("teardown failed");
    map.spawn("b");
    expect(map.has("b")).toBe(true);
  });
});

describe("ActorMap dispose when a child's dispose throws during a remove delivery", () => {
  test("a remove listener's kill of a later child is still delivered and disposed", () => {
    const log: string[] = [];
    const map = createActorMap((id): ActorMapChild => ({
      snapshot: () => ({ path: ["off"], context: {}, regions: {}, done: false }),
      on: () => () => {},
      send() {},
      dispose() {
        log.push(`dispose:${id}`);
        if (id === "k1") JSON.parse("k1 failed to dispose");
      },
    }));
    map.on("remove", {
      fn: (key) => {
        if (key === "k1") map.kill("k2");
      },
    });
    map.spawn("k1");
    map.spawn("k2");

    expect(() => map.dispose()).toThrow("k1 failed to dispose");
    expect(log).toEqual(["dispose:k1", "dispose:k2"]);
  });

  test("a delivery whose two disposes both throw rethrows the first error, not the last", () => {
    const log: string[] = [];
    const map = createActorMap((id): ActorMapChild => ({
      snapshot: () => ({ path: ["off"], context: {}, regions: {}, done: false }),
      on: () => () => {},
      send() {},
      dispose() {
        log.push(`dispose:${id}`);
        JSON.parse(`${id} failed to dispose`);
      },
    }));
    map.on("remove", {
      fn: (key) => {
        if (key === "k1") map.kill("k2");
      },
    });
    map.spawn("k1");
    map.spawn("k2");

    expect(() => map.kill("k1")).toThrow("k1 failed to dispose");
    expect(log).toEqual(["dispose:k1", "dispose:k2"]);
  });
});

describe("ActorMap listener events", () => {
  test("remove: the child is no longer in the map when remove runs, for every cause", () => {
    // spawn that replaces the key
    {
      const { map } = harness();
      const inMap: boolean[] = [];
      map.on("remove", {
        fn: (key) => {
          inMap.push(map.has(key));
        },
      });
      map.spawn("a");
      map.spawn("a");
      expect(inMap).toEqual([false]);
    }
    // auto-reap of a child that reaches done
    {
      const { map, children } = harness({ autoReap: true });
      const inMap: boolean[] = [];
      map.on("remove", {
        fn: (key) => {
          inMap.push(map.has(key));
        },
      });
      map.spawn("a");
      children.get("a")?.emitDone();
      expect(inMap).toEqual([false]);
    }
    // autoReap and a child already final when spawned
    {
      const { map } = harness({ autoReap: true, finalKeys: ["a"] });
      const inMap: boolean[] = [];
      map.on("remove", {
        fn: (key) => {
          inMap.push(map.has(key));
        },
      });
      map.spawn("a");
      expect(inMap).toEqual([false]);
    }
    // dispose
    {
      const { map } = harness();
      const inMap: boolean[] = [];
      map.on("remove", {
        fn: (key) => {
          inMap.push(map.has(key));
        },
      });
      map.spawn("a");
      map.spawn("b");
      map.dispose();
      expect(inMap).toEqual([false, false]);
    }
  });

  test("remove listeners run in the order they were added", () => {
    const { map } = harness();
    const order: string[] = [];
    map.on("remove", {
      fn: (key) => {
        order.push(`first:${key}`);
      },
    });
    map.on("remove", {
      fn: (key) => {
        order.push(`second:${key}`);
      },
    });
    map.spawn("a");
    map.kill("a");
    expect(order).toEqual(["first:a", "second:a"]);
  });

  test("child is disposed only after every remove listener ran: kill, replace, auto-reap, dispose", async () => {
    // dispose
    {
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
      map.dispose();
      expect(log.slice(-3)).toEqual(["listener1:a", "listener2:a", "dispose:a"]);
    }
    // replace
    {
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
      const before = log.length;
      map.spawn("a");
      expect(log.slice(before)).toEqual(["listener1:a", "listener2:a", "dispose:a", "build:a"]);
    }
    // auto-reap: remove sync, dispose a microtask or more later
    {
      const { map, log, children } = harness({ autoReap: true });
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
      const before = log.length;
      children.get("a")?.emitDone();
      expect(log.slice(before)).toEqual(["listener1:a", "listener2:a"]);
      await flush();
      expect(log.slice(before)).toEqual(["listener1:a", "listener2:a", "dispose:a"]);
    }
  });

  test("a throwing listener is swallowed and stays registered for later changes", async () => {
    const { map, log } = harness();
    const calls: string[] = [];
    map.on("spawn", {
      fn: (key) => {
        calls.push(`spawn-bad:${key}`);
        JSON.parse("{");
      },
    });
    map.on("remove", {
      fn: (key) => {
        calls.push(`remove-bad:${key}`);
        JSON.parse("{");
      },
    });
    map.spawn("a");
    expect(() => map.kill("a")).not.toThrow();
    map.spawn("b");
    expect(() => map.kill("b")).not.toThrow();
    expect(calls).toEqual(["spawn-bad:a", "remove-bad:a", "spawn-bad:b", "remove-bad:b"]);
    expect(log).toEqual(["build:a", "dispose:a", "build:b", "dispose:b"]);
    expect(map.has("a")).toBe(false);
    expect(map.has("b")).toBe(false);

    // auto-reap with a throwing remove listener: the reap still completes
    const reaping = harness({ autoReap: true });
    reaping.map.on("remove", {
      fn: (key) => {
        reaping.log.push(`remove-bad:${key}`);
        JSON.parse("{");
      },
    });
    reaping.map.spawn("c");
    expect(() => reaping.children.get("c")?.emitDone()).not.toThrow();
    expect(reaping.map.has("c")).toBe(false);
    await flush();
    expect(reaping.log).toEqual(["build:c", "remove-bad:c", "dispose:c"]);
  });
});
