import { describe, expect, it } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";
import type { VizLiveStep, VizWatchMessage } from "../schema.ts";
import { parseWatchMessage } from "./watch-message.ts";

const fullStep: VizLiveStep = {
  from: "photos.idle",
  event: "PICK",
  to: "photos.sendingPhoto",
  outcome: "transition",
  actor: { map: "photos", key: "a" },
  effects: ["log"],
  sent: ["DONE"],
  context: { n: 1 },
  error: null,
  message: { sender: "", dropped: null, payload: { id: 7 } },
};

const secondStep: VizLiveStep = {
  from: "busy",
  event: "tick",
  to: "busy",
  outcome: "stay",
  effects: [],
  sent: [],
  context: {},
  error: "boom",
  message: { sender: null, dropped: "noHandler" },
};

const stepMessage: VizWatchMessage = {
  kind: "step",
  machine: "upload",
  last: fullStep,
  after: [
    secondStep,
    { ...fullStep, actor: { region: "upload" }, message: { sender: "", dropped: null } },
  ],
  state: {
    state: "busy",
    regions: { upload: "upload.sendingPhoto" },
    children: [{ map: "photos", key: "a", state: "photos.idle" }],
    context: { n: 1, items: [1, "two", null] },
    payload: null,
  },
};

/** JSON null, typed as unknown so tests need no null literal. */
const JSON_NULL: unknown = JSON.parse("null");

const nullLastMessage: VizWatchMessage = {
  kind: "step",
  machine: "upload",
  last: null,
  after: [],
  state: { state: "idle", regions: {}, children: [], context: {}, payload: { ok: true } },
};

const openMessage: VizWatchMessage = {
  kind: "open",
  viz: { schemaVersion: VIZ_SCHEMA_VERSION, machines: [] },
};

interface MutateOptions {
  path: Array<string | number>;
  value: unknown;
}

function isObject(value: unknown): value is object {
  return value instanceof Object;
}

/** Replace one field of a JSON object tree by path, then serialize. Undefined deletes the key. */
function mutate(base: unknown, options: MutateOptions): string {
  const copy: unknown = structuredClone(base);
  const key = options.path.at(-1);
  if (key === undefined) return JSON.stringify(copy);
  let node: unknown = copy;
  for (const segment of options.path.slice(0, -1)) {
    node = isObject(node) ? Reflect.get(node, segment) : undefined;
  }
  if (isObject(node)) {
    if (options.value === undefined) Reflect.deleteProperty(node, key);
    else Reflect.set(node, key, options.value);
  }
  return JSON.stringify(copy);
}

describe("parseWatchMessage round trips", () => {
  it("open message round trips", () => {
    expect(parseWatchMessage(JSON.stringify(openMessage))).toEqual(Either.right(openMessage));
  });

  it("step with null last round trips", () => {
    expect(parseWatchMessage(JSON.stringify(nullLastMessage))).toEqual(
      Either.right(nullLastMessage),
    );
  });

  it("full step with actor, message and two after steps round trips", () => {
    expect(parseWatchMessage(JSON.stringify(stepMessage))).toEqual(Either.right(stepMessage));
  });
});

describe("parseWatchMessage wrong-type mutations", () => {
  const cases: Array<[string, Array<string | number>, unknown, string]> = [
    ["machine not string", ["machine"], 5, "$.machine"],
    ["last not object", ["last"], "x", "$.last"],
    ["after not array", ["after"], {}, "$.after"],
    ["after entry not object", ["after", 1], JSON_NULL, "$.after[1]"],
    ["last.from not string", ["last", "from"], 1, "$.last.from"],
    ["last.event null", ["last", "event"], JSON_NULL, "$.last.event"],
    ["last.outcome bad enum", ["last", "outcome"], "bogus", "$.last.outcome"],
    ["last.actor not ref", ["last", "actor"], {}, "$.last.actor"],
    ["last.effects not array", ["last", "effects"], "x", "$.last.effects"],
    ["last.sent not array", ["last", "sent"], 3, "$.last.sent"],
    ["last.error number", ["last", "error"], 3, "$.last.error"],
    ["last.message.sender number", ["last", "message", "sender"], 3, "$.last.message.sender"],
    ["last.message.dropped bad", ["last", "message", "dropped"], "other", "$.last.message.dropped"],
    ["after[0].to missing", ["after", 0, "to"], undefined, "$.after[0].to"],
    ["state.state number", ["state", "state"], 1, "$.state.state"],
    ["state.regions array", ["state", "regions"], [], "$.state.regions"],
    ["state.regions value number", ["state", "regions", "upload"], 1, "$.state.regions.upload"],
    ["state.children entry bad map", ["state", "children", 0, "map"], 1, "$.state.children[0].map"],
    ["state.context missing", ["state", "context"], undefined, "$.state.context"],
    ["state.payload missing", ["state", "payload"], undefined, "$.state.payload"],
    ["state missing", ["state"], undefined, "$.state"],
  ];
  for (const [name, path, value, issuePath] of cases) {
    it(`${name} -> one issue at ${issuePath}`, () => {
      const text = mutate(stepMessage, { path, value });
      const result = parseWatchMessage(text);
      expect(result).toEqual(Either.left([{ path: issuePath, message: expect.any(String) }]));
    });
  }

  it("open with wrong schemaVersion -> one issue at $.viz.schemaVersion", () => {
    const text = mutate(openMessage, { path: ["viz", "schemaVersion"], value: "20" });
    expect(parseWatchMessage(text)).toEqual(
      Either.left([{ path: "$.viz.schemaVersion", message: expect.any(String) }]),
    );
  });
});
