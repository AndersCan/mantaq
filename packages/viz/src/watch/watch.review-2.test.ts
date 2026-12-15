import { VirtualClock } from "@mantaq/core";
import type { VizDocument, VizMachine } from "../schema.ts";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import { expect, test } from "vite-plus/test";
import { prOpened, pullRequests } from "./fixtures/pull-requests.ts";
import type { Made } from "./observe/observe.ts";
import { watch } from "./watch.ts";

const NONE = JSON.parse("null");

function machine(id: string): VizMachine {
  return {
    id,
    initial: "watching",
    regions: [],
    maps: [],
    actors: [],
    states: [],
    events: [],
    outputs: [],
    partOutputs: {},
    context: [],
    partContext: {},
    edges: [],
    fuzz: NONE,
    runs: [],
  };
}

function doc(): VizDocument {
  return { schemaVersion: VIZ_SCHEMA_VERSION, machines: [machine("a"), machine("b")] };
}

test("a machine watch() cannot observe gives Left and leaves the earlier machines unwatched", () => {
  const { actor } = pullRequests(VirtualClock());
  // Passes isActor (send, snapshot, inject) but has no `on` or `state`.
  const odd: Made = JSON.parse("{}");
  Reflect.set(odd, "actor", { send() {}, snapshot() {}, inject() {} });
  let defers = 0;
  let result: unknown;
  let thrown: unknown;
  try {
    result = watch({
      viz: doc(),
      machines: { a: { actor }, b: odd },
      defer: () => {
        defers += 1;
      },
    });
  } catch (error: unknown) {
    thrown = error;
  }
  actor.send(prOpened.create({ id: "1" }));
  expect({
    thrown,
    isLeft: Array.isArray(result) && result[0] !== undefined,
    defers,
  }).toStrictEqual({
    thrown: undefined,
    isLeft: true,
    defers: 0,
  });
});
