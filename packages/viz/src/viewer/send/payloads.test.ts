import { decodePayloads, encodePayloads, legacyPayloads, withEdit } from "./payloads.ts";
import { describe, expect, test } from "vite-plus/test";
import type { VizEvent } from "../../schema.ts";

describe("payload changes", () => {
  test("an edit sets one field of one event, and undefined drops it and then the event", () => {
    const first = withEdit({}, { event: "pay", field: "coupon", value: "free" });
    const second = withEdit(first, { event: "pay", field: "total", value: 3 });
    const dropped = withEdit(
      withEdit(second, { event: "pay", field: "coupon", value: undefined }),
      {
        event: "pay",
        field: "total",
        value: undefined,
      },
    );
    expect({ first, second, dropped }).toEqual({
      first: { pay: { coupon: "free" } },
      second: { pay: { coupon: "free", total: 3 } },
      dropped: {},
    });
  });

  test("round-trip through the address; entries with no event, no = or a non-object are skipped", () => {
    const payloads = { pay: { coupon: "a=b" }, add: { lines: [1] } };
    const decoded = decodePayloads([...encodePayloads(payloads), "bad", "=1", "x=3", "y={"]);
    expect(decoded).toEqual(payloads);
  });

  test("an old field value applies to every event that has a field of that name", () => {
    const field = {
      name: "code",
      type: "string",
      optional: false,
      doc: "",
      input: "text" as const,
      choices: [],
      sample: "c",
    };
    const events: VizEvent[] = [
      { id: "ask", internal: false, doc: "", payload: [field] },
      { id: "answered", internal: false, doc: "", payload: [field, { ...field, name: "answer" }] },
      { id: "ping", internal: false, doc: "", payload: [] },
    ];
    expect(legacyPayloads({ code: "c1", other: 1 }, events)).toEqual({
      ask: { code: "c1" },
      answered: { code: "c1" },
    });
  });
});

test("the changed fields of an event whose id holds = or > round-trip", () => {
  const payloads = { "a=b": { n: 1 }, "a>b": { n: 2 }, go: { n: 3 } };
  expect(decodePayloads(encodePayloads(payloads))).toEqual(payloads);
});

test("an entry of an older link whose id holds > or % is read as written", () => {
  expect(decodePayloads(['a>={"n":1}', 'a%3Db={"n":2}'])).toEqual({
    "a>": { n: 1 },
    "a%3Db": { n: 2 },
  });
});

test("an old `=id=` entry does not replace a field read from the id's own entry", () => {
  expect(decodePayloads(['a={"f":"2"}', '=a={"f":"1"}'])).toEqual({ a: { f: "2" } });
  expect(decodePayloads(['=a={"f":"1"}'])).toEqual({});
});
