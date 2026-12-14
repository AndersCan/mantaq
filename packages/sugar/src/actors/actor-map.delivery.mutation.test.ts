import { createActorMap } from "./actor-map.ts";
import type { ActorMapChild } from "./actor-map.ts";
import type { Snapshot } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";

interface FakeChildOptions {
  log: string[];
}

function fakeChild(name: string, options: FakeChildOptions): ActorMapChild {
  return {
    snapshot(): Snapshot {
      return { path: ["off"], context: {}, regions: {}, done: false };
    },
    on() {
      return () => {};
    },
    send() {},
    dispose() {
      options.log.push(`dispose:${name}`);
    },
  };
}

function harness() {
  const log: string[] = [];
  const children: ActorMapChild[] = [];
  const map = createActorMap((key) => {
    const child = fakeChild(`${key}#${children.length}`, { log });
    children.push(child);
    log.push(`build:${key}`);
    return child;
  });
  return { map, log, children };
}

describe("ActorMap change delivery", () => {
  test("a change a listener makes is heard after the listeners of the current change", () => {
    const { map, log } = harness();
    const heard: string[] = [];
    map.on("spawn", {
      fn: (key) => {
        heard.push(`first:${key}`);
        if (key === "a") map.spawn("b");
      },
    });
    map.on("spawn", {
      fn: (key) => {
        heard.push(`second:${key}`);
      },
    });
    map.spawn("a");
    expect(heard).toEqual(["first:a", "second:a", "first:b", "second:b"]);
    expect(log).toEqual(["build:a", "build:b"]);
  });

  test("a throwing listener is ignored and the later listeners still hear the change", () => {
    const { map } = harness();
    const heard: string[] = [];
    map.on("spawn", {
      fn: () => {
        throw new Error("listener failed");
      },
    });
    map.on("spawn", {
      fn: (key) => {
        heard.push(key);
      },
    });
    map.spawn("a");
    expect(map.has("a")).toBe(true);
    expect(heard).toEqual(["a"]);
  });

  test("a remove listener that refills the key during a replace wins over the replace", () => {
    const { map, log, children } = harness();
    let refilled = false;
    map.on("remove", {
      fn: (key) => {
        if (key === "a" && !refilled) {
          refilled = true;
          map.spawn("a");
        }
      },
    });
    map.spawn("a");
    map.spawn("a");
    expect(map.get("a")).toBe(children[1]);
    expect(map.size).toBe(1);
    expect(log).toEqual(["build:a", "build:a", "dispose:a#0"]);
  });

  test("unsubscribing a listener stops it hearing later changes", () => {
    const { map } = harness();
    const seen: string[] = [];
    const off = map.on("spawn", {
      fn: (key) => {
        seen.push(key);
      },
    });
    map.spawn("a");
    off();
    map.spawn("b");
    expect(seen).toEqual(["a"]);
  });
});
