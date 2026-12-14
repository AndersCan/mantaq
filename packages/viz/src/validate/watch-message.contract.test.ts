import { describe, expect, it } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { VIZ_SCHEMA_VERSION, type VizWatchMessage } from "../schema.ts";
import { parseWatchMessage } from "./watch-message.ts";

/** Expected values are written as JSON text, so null can appear without a null literal. */
function json(text: string): VizWatchMessage {
  const parsed: VizWatchMessage = JSON.parse(text);
  return parsed;
}

const IDLE = '{"state":"idle","regions":{},"children":[],"context":{},"payload":null}';
const IDLE_STEP = `{"kind":"step","machine":"upload","last":null,"after":[],"state":${IDLE}}`;

interface StepParts {
  machine?: string;
  last?: string;
  after?: string;
  state?: string;
}

/** A step text: every field defaults to its valid value; a part is raw JSON text. */
function step(parts: StepParts): string {
  const machine = parts.machine ?? '"upload"';
  const last = parts.last ?? "null";
  const after = parts.after ?? "[]";
  const current = parts.state ?? IDLE;
  return `{"kind":"step","machine":${machine},"last":${last},"after":${after},"state":${current}}`;
}

/** Renders named raw JSON fragments as one object text. */
function render(fields: Record<string, string>): string {
  const pairs: string[] = [];
  for (const [key, text] of Object.entries(fields)) pairs.push(`"${key}":${text}`);
  const joined = pairs.join(",");
  return `{${joined}}`;
}

/** A live step text with some fields replaced by raw JSON text. */
function live(replace: Record<string, string>): string {
  return render({
    from: '"idle"',
    event: '"go"',
    to: '"busy"',
    outcome: '"transition"',
    effects: "[]",
    sent: "[]",
    context: "null",
    error: "null",
    ...replace,
  });
}

/** A state text with some fields replaced by raw JSON text. */
function state(replace: Record<string, string>): string {
  return render({
    state: '"idle"',
    regions: "{}",
    children: "[]",
    context: "{}",
    payload: "null",
    ...replace,
  });
}

const NOT_OBJECT = "expected object";
const ENUM = "expected one of transition, stay, ignored, missing";
const ACTOR = "expected {region} or {map, key}";

describe("parseWatchMessage: text that is not JSON", () => {
  it('text that is not JSON -> Left [{ path: "$", message: "invalid JSON: <reason>" }]', () => {
    expect(parseWatchMessage("{")).toEqual(
      Either.left([{ path: "$", message: expect.stringMatching(/^invalid JSON: /) }]),
    );
  });

  it("the invalid JSON reason is the parse error's message, without its class name", () => {
    expect(parseWatchMessage("{")).toEqual(
      Either.left([
        { path: "$", message: expect.stringMatching(/^invalid JSON: (?!SyntaxError)\S/) },
      ]),
    );
  });
});

describe("parseWatchMessage: not an object", () => {
  it.each(["null", "1", "true", '"text"', "[]", "[{}]"])(
    'not an object -> Left [{ path: "$", message: "expected object" }]: %s',
    (text) => {
      expect(parseWatchMessage(text)).toEqual(Either.left([{ path: "$", message: NOT_OBJECT }]));
    },
  );
});

describe("parseWatchMessage: kind", () => {
  const issue = { path: "$.kind", message: "expected one of open, step" };

  it('kind neither "open" nor "step" -> Left [{ path: "$.kind" }]: other string', () => {
    expect(parseWatchMessage('{"kind":"other"}')).toEqual(Either.left([issue]));
  });

  it('kind neither "open" nor "step" -> Left [{ path: "$.kind" }]: non-string kind', () => {
    expect(parseWatchMessage('{"kind":1}')).toEqual(Either.left([issue]));
  });

  it('kind neither "open" nor "step" -> Left [{ path: "$.kind" }]: kind missing', () => {
    expect(parseWatchMessage("{}")).toEqual(Either.left([issue]));
  });
});

describe("parseWatchMessage: open", () => {
  it('open: viz checked by validateViz, "$.schemaVersion" -> "$.viz.schemaVersion"', () => {
    expect(parseWatchMessage('{"kind":"open","viz":{"schemaVersion":1,"machines":[]}}')).toEqual(
      Either.left([
        { path: "$.viz.schemaVersion", message: `expected ${VIZ_SCHEMA_VERSION}, got 1` },
      ]),
    );
  });

  it('open: each validateViz issue keeps its index, leading "$" replaced by "$.viz"', () => {
    expect(
      parseWatchMessage(
        `{"kind":"open","viz":{"schemaVersion":${VIZ_SCHEMA_VERSION},"machines":[5,6]}}`,
      ),
    ).toEqual(
      Either.left([
        { path: "$.viz.machines[0]", message: NOT_OBJECT },
        { path: "$.viz.machines[1]", message: NOT_OBJECT },
      ]),
    );
  });

  it('open: viz not an object -> Left [{ path: "$.viz", message: "expected object" }]: null', () => {
    expect(parseWatchMessage('{"kind":"open","viz":null}')).toEqual(
      Either.left([{ path: "$.viz", message: NOT_OBJECT }]),
    );
  });

  it('open: viz not an object -> Left [{ path: "$.viz", message: "expected object" }]: array', () => {
    expect(parseWatchMessage('{"kind":"open","viz":[]}')).toEqual(
      Either.left([{ path: "$.viz", message: NOT_OBJECT }]),
    );
  });

  it('open: viz not an object -> Left [{ path: "$.viz", message: "expected object" }]: missing', () => {
    expect(parseWatchMessage('{"kind":"open"}')).toEqual(
      Either.left([{ path: "$.viz", message: NOT_OBJECT }]),
    );
  });

  it('open: Right { kind: "open", viz } holding the document validateViz checked', () => {
    expect(
      parseWatchMessage(
        `{"kind":"open","viz":{"schemaVersion":${VIZ_SCHEMA_VERSION},"machines":[]}}`,
      ),
    ).toEqual(
      Either.right(
        json(`{"kind":"open","viz":{"schemaVersion":${VIZ_SCHEMA_VERSION},"machines":[]}}`),
      ),
    );
  });

  it("open: unknown top-level fields are dropped from the Right value", () => {
    expect(
      parseWatchMessage(
        `{"kind":"open","viz":{"schemaVersion":${VIZ_SCHEMA_VERSION},"machines":[]},"extra":1}`,
      ),
    ).toEqual(
      Either.right(
        json(`{"kind":"open","viz":{"schemaVersion":${VIZ_SCHEMA_VERSION},"machines":[]}}`),
      ),
    );
  });
});

describe("parseWatchMessage: step fields", () => {
  it('step: machine string -> Left [{ path: "$.machine", message: "expected string" }]', () => {
    expect(parseWatchMessage(step({ machine: "5" }))).toEqual(
      Either.left([{ path: "$.machine", message: "expected string" }]),
    );
  });

  it('step: state an object -> Left [{ path: "$.state", message: "expected object" }]: null', () => {
    expect(parseWatchMessage(step({ state: "null" }))).toEqual(
      Either.left([{ path: "$.state", message: NOT_OBJECT }]),
    );
  });

  it('step: state an object -> Left [{ path: "$.state", message: "expected object" }]: array', () => {
    expect(parseWatchMessage(step({ state: "[]" }))).toEqual(
      Either.left([{ path: "$.state", message: NOT_OBJECT }]),
    );
  });

  it('step: after an array -> Left [{ path: "$.after", message: "expected array" }]', () => {
    expect(parseWatchMessage(step({ after: "{}" }))).toEqual(
      Either.left([{ path: "$.after", message: "expected array" }]),
    );
  });

  it('step: after item not an object -> Left [{ path: "$.after[0]", message: "expected object" }]', () => {
    expect(parseWatchMessage(step({ after: "[5]" }))).toEqual(
      Either.left([{ path: "$.after[0]", message: NOT_OBJECT }]),
    );
  });

  it('step: after item an array -> Left [{ path: "$.after[0]", message: "expected object" }]', () => {
    expect(parseWatchMessage(step({ after: "[[]]" }))).toEqual(
      Either.left([{ path: "$.after[0]", message: NOT_OBJECT }]),
    );
  });

  it("step: after items with issues report each item's own index", () => {
    expect(parseWatchMessage(step({ after: "[5,6]" }))).toEqual(
      Either.left([
        { path: "$.after[0]", message: NOT_OBJECT },
        { path: "$.after[1]", message: NOT_OBJECT },
      ]),
    );
  });

  it('step: after live step issue carries its index path, "$.after[0].outcome"', () => {
    expect(parseWatchMessage(step({ after: `[${live({ outcome: '"moved"' })}]` }))).toEqual(
      Either.left([{ path: "$.after[0].outcome", message: ENUM }]),
    );
  });
});

describe("parseWatchMessage: last", () => {
  it('last missing -> Left [{ path: "$.last", message: "expected null or object" }]', () => {
    const text = `{"kind":"step","machine":"upload","after":[],"state":${IDLE}}`;
    expect(parseWatchMessage(text)).toEqual(
      Either.left([{ path: "$.last", message: "expected null or object" }]),
    );
  });

  it('last neither null nor an object -> Left [{ path: "$.last" }]: string', () => {
    expect(parseWatchMessage(step({ last: '"x"' }))).toEqual(
      Either.left([{ path: "$.last", message: "expected null or object" }]),
    );
  });

  it('last neither null nor an object -> Left [{ path: "$.last" }]: array', () => {
    expect(parseWatchMessage(step({ last: "[]" }))).toEqual(
      Either.left([{ path: "$.last", message: "expected null or object" }]),
    );
  });
});

describe("parseWatchMessage: live step", () => {
  it('live step from, event, to strings -> "$.last.from" etc. expected string', () => {
    expect(parseWatchMessage(step({ last: live({ from: "1", event: "2", to: "3" }) }))).toEqual(
      Either.left([
        { path: "$.last.from", message: "expected string" },
        { path: "$.last.event", message: "expected string" },
        { path: "$.last.to", message: "expected string" },
      ]),
    );
  });

  it('live step outcome one of transition, stay, ignored, missing -> "$.last.outcome"', () => {
    expect(parseWatchMessage(step({ last: live({ outcome: '"moved"' }) }))).toEqual(
      Either.left([{ path: "$.last.outcome", message: ENUM }]),
    );
  });

  it.each(["transition", "stay", "ignored", "missing"])(
    "live step outcome %s is accepted",
    (outcome) => {
      expect(parseWatchMessage(step({ last: live({ outcome: `"${outcome}"` }) }))).toEqual(
        Either.right(json(step({ last: live({ outcome: `"${outcome}"` }) }))),
      );
    },
  );

  it('live step actor neither {region} nor {map, key} -> "$.last.actor" expected {region} or {map, key}', () => {
    expect(parseWatchMessage(step({ last: live({ actor: "{}" }) }))).toEqual(
      Either.left([{ path: "$.last.actor", message: ACTOR }]),
    );
  });

  it('live step actor null -> "$.last.actor" expected {region} or {map, key}', () => {
    expect(parseWatchMessage(step({ last: live({ actor: "null" }) }))).toEqual(
      Either.left([{ path: "$.last.actor", message: ACTOR }]),
    );
  });

  it('live step actor {map} without key -> "$.last.actor" expected {region} or {map, key}', () => {
    expect(parseWatchMessage(step({ last: live({ actor: '{"map":"photos"}' }) }))).toEqual(
      Either.left([{ path: "$.last.actor", message: ACTOR }]),
    );
  });

  it('live step actor region not a string -> "$.last.actor" expected {region} or {map, key}', () => {
    expect(parseWatchMessage(step({ last: live({ actor: '{"region":5}' }) }))).toEqual(
      Either.left([{ path: "$.last.actor", message: ACTOR }]),
    );
  });

  it('live step actor map not a string -> "$.last.actor" expected {region} or {map, key}', () => {
    expect(parseWatchMessage(step({ last: live({ actor: '{"map":1,"key":"p1"}' }) }))).toEqual(
      Either.left([{ path: "$.last.actor", message: ACTOR }]),
    );
  });

  it('after live step actor neither {region} nor {map, key} -> "$.after[0].actor"', () => {
    expect(parseWatchMessage(step({ after: `[${live({ actor: "{}" })}]` }))).toEqual(
      Either.left([{ path: "$.after[0].actor", message: ACTOR }]),
    );
  });

  it('live step effects and sent string arrays -> "$.last.effects", "$.last.sent" expected string[]', () => {
    expect(parseWatchMessage(step({ last: live({ effects: "[1]", sent: '"x"' }) }))).toEqual(
      Either.left([
        { path: "$.last.effects", message: "expected string[]" },
        { path: "$.last.sent", message: "expected string[]" },
      ]),
    );
  });

  it('live step context JSON; a missing key -> "$.last.context" expected JSON value', () => {
    const withoutContext = live({}).replace(',"context":null', "");
    expect(parseWatchMessage(step({ last: withoutContext }))).toEqual(
      Either.left([{ path: "$.last.context", message: "expected JSON value" }]),
    );
  });

  it('live step error string or null -> "$.last.error" expected string', () => {
    expect(parseWatchMessage(step({ last: live({ error: "5" }) }))).toEqual(
      Either.left([{ path: "$.last.error", message: "expected string" }]),
    );
  });

  it('live step message present but not an object -> "$.last.message" expected object', () => {
    expect(parseWatchMessage(step({ last: live({ message: "5" }) }))).toEqual(
      Either.left([{ path: "$.last.message", message: NOT_OBJECT }]),
    );
  });

  it('live step message null -> "$.last.message" expected object', () => {
    expect(parseWatchMessage(step({ last: live({ message: "null" }) }))).toEqual(
      Either.left([{ path: "$.last.message", message: NOT_OBJECT }]),
    );
  });

  it('live step message sender not a string or null -> "$.last.message.sender" expected string', () => {
    expect(
      parseWatchMessage(step({ last: live({ message: '{"sender":5,"dropped":null}' }) })),
    ).toEqual(Either.left([{ path: "$.last.message.sender", message: "expected string" }]));
  });

  it('live step message dropped not noHandler or null -> "$.last.message.dropped" expected noHandler or null', () => {
    expect(
      parseWatchMessage(step({ last: live({ message: '{"sender":null,"dropped":"x"}' }) })),
    ).toEqual(
      Either.left([{ path: "$.last.message.dropped", message: "expected noHandler or null" }]),
    );
  });
});

describe("parseWatchMessage: state", () => {
  it('state.state string -> "$.state.state" expected string', () => {
    expect(parseWatchMessage(step({ state: state({ state: "1" }) }))).toEqual(
      Either.left([{ path: "$.state.state", message: "expected string" }]),
    );
  });

  it('regions an object -> Left [{ path: "$.state.regions", message: "expected object" }]', () => {
    expect(parseWatchMessage(step({ state: state({ regions: '"x"' }) }))).toEqual(
      Either.left([{ path: "$.state.regions", message: NOT_OBJECT }]),
    );
  });

  it('regions an array -> Left [{ path: "$.state.regions", message: "expected object" }]', () => {
    expect(parseWatchMessage(step({ state: state({ regions: "[]" }) }))).toEqual(
      Either.left([{ path: "$.state.regions", message: NOT_OBJECT }]),
    );
  });

  it('regions values strings -> Left [{ path: "$.state.regions.<key>", message: "expected string" }]', () => {
    expect(parseWatchMessage(step({ state: state({ regions: '{"upload":5}' }) }))).toEqual(
      Either.left([{ path: "$.state.regions.upload", message: "expected string" }]),
    );
  });

  it('children an array -> Left [{ path: "$.state.children", message: "expected array" }]', () => {
    expect(parseWatchMessage(step({ state: state({ children: '"x"' }) }))).toEqual(
      Either.left([{ path: "$.state.children", message: "expected array" }]),
    );
  });

  it('children items objects -> Left [{ path: "$.state.children[0]", message: "expected object" }]', () => {
    expect(parseWatchMessage(step({ state: state({ children: "[5]" }) }))).toEqual(
      Either.left([{ path: "$.state.children[0]", message: NOT_OBJECT }]),
    );
  });

  it('children items { map, key, state } strings -> "$.state.children[0].key" expected string', () => {
    expect(
      parseWatchMessage(
        step({ state: state({ children: '[{"map":"photos","key":1,"state":"s"}]' }) }),
      ),
    ).toEqual(Either.left([{ path: "$.state.children[0].key", message: "expected string" }]));
  });

  it("state context and payload JSON; a missing key is an issue, in that order", () => {
    const withoutBoth = `{"state":"idle","regions":{},"children":[]}`;
    expect(parseWatchMessage(step({ state: withoutBoth }))).toEqual(
      Either.left([
        { path: "$.state.context", message: "expected JSON value" },
        { path: "$.state.payload", message: "expected JSON value" },
      ]),
    );
  });
});

describe("parseWatchMessage: reading order", () => {
  it("issues come back in reading order: machine, last fields in order, after, state", () => {
    const text = step({
      machine: "1",
      last: live({ from: "2", outcome: '"x"', error: "5" }),
      after: "[5]",
      state: '"x"',
    });
    expect(parseWatchMessage(text)).toEqual(
      Either.left([
        { path: "$.machine", message: "expected string" },
        { path: "$.last.from", message: "expected string" },
        { path: "$.last.outcome", message: ENUM },
        { path: "$.last.error", message: "expected string" },
        { path: "$.after[0]", message: NOT_OBJECT },
        { path: "$.state", message: NOT_OBJECT },
      ]),
    );
  });
});

describe("parseWatchMessage: Right value", () => {
  it("a step with every field present is returned as the same value", () => {
    const text = step({
      last: live({
        actor: '{"map":"photos","key":"p1"}',
        effects: '["save"]',
        sent: '["done"]',
        context: '{"n":1}',
        message: '{"sender":"","dropped":null,"payload":{"id":"x"}}',
      }),
      after: `[${live({ outcome: '"stay"', actor: '{"region":"upload"}', error: '"boom"' })}]`,
      state: state({
        state: '"busy"',
        regions: '{"upload":"upload.sendingPhoto"}',
        children: '[{"map":"photos","key":"p1","state":"photos.sending"}]',
        context: '{"n":1}',
        payload: '"x"',
      }),
    });
    expect(parseWatchMessage(text)).toEqual(Either.right(json(text)));
  });

  it("last null and after [] are accepted; state payload null when none", () => {
    expect(parseWatchMessage(IDLE_STEP)).toEqual(Either.right(json(IDLE_STEP)));
  });

  it("unknown fields are dropped at every level of the Right value", () => {
    const text = `{"kind":"step","machine":"upload","last":${live({})},"after":[],"state":{"state":"idle","regions":{},"children":[{"map":"m","key":"k","state":"s","extra":2}],"context":{},"payload":null,"extra":1},"extra":3}`;
    expect(parseWatchMessage(text)).toEqual(
      Either.right(
        json(
          `{"kind":"step","machine":"upload","last":${live({})},"after":[],"state":{"state":"idle","regions":{},"children":[{"map":"m","key":"k","state":"s"}],"context":{},"payload":null}}`,
        ),
      ),
    );
  });

  it("an absent actor, message or message.payload stays absent", () => {
    const text = step({
      last: live({ message: '{"sender":"upload","dropped":null}' }),
      after: `[${live({})}]`,
    });
    expect(parseWatchMessage(text)).toStrictEqual(
      Either.right(
        json(
          step({
            last: live({ message: '{"sender":"upload","dropped":null}' }),
            after: `[${live({})}]`,
          }),
        ),
      ),
    );
  });

  it("actor {region} and actor {map, key} are accepted", () => {
    const text = step({
      last: live({ actor: '{"region":"upload"}' }),
      after: `[${live({ actor: '{"map":"photos","key":"p1"}' })}]`,
    });
    expect(parseWatchMessage(text)).toEqual(Either.right(json(text)));
  });

  it("actor with a string region wins over map and key", () => {
    const text = step({ last: live({ actor: '{"region":"upload","map":1}' }) });
    expect(parseWatchMessage(text)).toEqual(
      Either.right(json(step({ last: live({ actor: '{"region":"upload"}' }) }))),
    );
  });

  it("message with sender null, dropped noHandler and payload is accepted", () => {
    const text = step({
      last: live({ message: '{"sender":null,"dropped":"noHandler","payload":{"id":1}}' }),
    });
    expect(parseWatchMessage(text)).toEqual(Either.right(json(text)));
  });
});

describe("parseWatchMessage: __proto__ keys", () => {
  it("a __proto__ key in state.regions stays a plain own key and the prototypes are Object.prototype", () => {
    const text = step({ state: state({ regions: '{"__proto__":"upload.sendingPhoto"}' }) });
    const result = parseWatchMessage(text);
    expect(result).toEqual(Either.right(json(text)));
    if (Either.isLeft(result)) return;
    const message = result[1];
    if (message.kind !== "step") return;
    expect(Object.getPrototypeOf(message)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(message.state.regions)).toBe(Object.prototype);
  });

  it("a __proto__ key in context stays a plain own key and the prototypes are Object.prototype", () => {
    const text = step({ state: state({ context: '{"__proto__":{"polluted":true}}' }) });
    const result = parseWatchMessage(text);
    expect(result).toEqual(Either.right(json(text)));
    if (Either.isLeft(result)) return;
    const message = result[1];
    if (message.kind !== "step") return;
    expect(Object.getPrototypeOf(message)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(message.state.context)).toBe(Object.prototype);
  });
});
