import { describe, expect, it } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { parseWatchMessage } from "./watch-message.ts";
import { MAX_JSON_DEPTH, readJson } from "./validate-read.ts";
import type { Reader } from "./validate-read.ts";

const DEPTH = 20000;
const TOO_DEEP = `expected JSON value at most ${MAX_JSON_DEPTH} levels deep`;

/** An array nested `levels` containers deep, innermost first. */
function nested(levels: number): unknown {
  let value: unknown = [];
  for (let level = 1; level < levels; level += 1) value = [value];
  return value;
}

describe("parseWatchMessage: deeply nested untrusted JSON", () => {
  it("returns an Either instead of throwing when state.context nests 20000 arrays deep", () => {
    const context = "[".repeat(DEPTH) + "]".repeat(DEPTH);
    const text = `{"kind":"step","machine":"m","last":null,"after":[],"state":{"state":"a","regions":{},"children":[],"context":${context},"payload":null}}`;
    expect(() => JSON.parse(text)).not.toThrow();
    expect(() => parseWatchMessage(text)).not.toThrow();
    expect(parseWatchMessage(text)).toEqual(
      Either.left([{ path: "$.state.context", message: TOO_DEEP }]),
    );
  });
});

describe("readJson depth limit", () => {
  it("accepts a value nested exactly MAX_JSON_DEPTH levels", () => {
    const reader: Reader = { issues: [] };
    readJson(reader, { record: { value: nested(MAX_JSON_DEPTH) }, key: "value", path: "$" });
    expect(reader.issues).toEqual([]);
  });

  it("reports one issue at the field path for a value one level too deep", () => {
    const reader: Reader = { issues: [] };
    readJson(reader, {
      record: { value: nested(MAX_JSON_DEPTH + 1) },
      key: "value",
      path: "$",
    });
    expect(reader.issues).toEqual([{ path: "$.value", message: TOO_DEEP }]);
  });
});

const NOT_JSON = "expected JSON value";

/** Runs readJson on a field holding `value`. The record is built in JS, so non-JSON values survive. */
function readValue(value: unknown): { result: unknown; reader: Reader } {
  const reader: Reader = { issues: [] };
  const result = readJson(reader, { record: { value }, key: "value", path: "$" });
  return { result, reader };
}

describe("readJson keeps JSON values", () => {
  it("keeps true", () => {
    const { result, reader } = readValue(true);
    expect(result).toEqual(true);
    expect(reader.issues).toEqual([]);
  });

  it("keeps false", () => {
    const { result, reader } = readValue(false);
    expect(result).toEqual(false);
    expect(reader.issues).toEqual([]);
  });

  it("keeps a string", () => {
    const { result, reader } = readValue("hello");
    expect(result).toEqual("hello");
    expect(reader.issues).toEqual([]);
  });

  it("keeps null", () => {
    const { result, reader } = readValue(JSON.parse("null"));
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([]);
  });

  it("keeps zero", () => {
    const { result, reader } = readValue(0);
    expect(result).toEqual(0);
    expect(reader.issues).toEqual([]);
  });

  it("keeps a negative finite number", () => {
    const { result, reader } = readValue(-1.5);
    expect(result).toEqual(-1.5);
    expect(reader.issues).toEqual([]);
  });

  it("keeps an array of JSON elements", () => {
    const { result, reader } = readValue([1, "a", true, JSON.parse("null")]);
    expect(result).toEqual([1, "a", true, JSON.parse("null")]);
    expect(reader.issues).toEqual([]);
  });

  it("keeps an object of JSON values", () => {
    const { result, reader } = readValue({ a: 1, b: "x", c: JSON.parse("null"), d: [true] });
    expect(result).toEqual({ a: 1, b: "x", c: JSON.parse("null"), d: [true] });
    expect(reader.issues).toEqual([]);
  });
});

describe("readJson rejects non-JSON values", () => {
  it("rejects NaN", () => {
    const { result, reader } = readValue(Number.NaN);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects positive Infinity", () => {
    const { result, reader } = readValue(Number.POSITIVE_INFINITY);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects negative Infinity", () => {
    const { result, reader } = readValue(Number.NEGATIVE_INFINITY);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects a function", () => {
    const { result, reader } = readValue(() => 1);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects undefined", () => {
    const { result, reader } = readValue(undefined);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects an array holding a function", () => {
    const { result, reader } = readValue([() => 1]);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects an array holding a function beside a JSON element", () => {
    const { result, reader } = readValue([1, () => 1]);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects an array holding undefined", () => {
    const { result, reader } = readValue([undefined]);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects an array holding Infinity", () => {
    const { result, reader } = readValue([Number.POSITIVE_INFINITY]);
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects an object holding a function", () => {
    const { result, reader } = readValue({ ok: 1, bad: () => 1 });
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });

  it("rejects an object holding NaN", () => {
    const { result, reader } = readValue({ bad: Number.NaN });
    expect(result).toEqual(JSON.parse("null"));
    expect(reader.issues).toEqual([{ path: "$.value", message: NOT_JSON }]);
  });
});
