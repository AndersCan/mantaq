import { describe, expect, it } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import type { VizLiveStep } from "../schema.ts";
import { parseWatchMessage } from "./watch-message.ts";

const IDLE = '{"state":"idle","regions":{},"children":[],"context":{},"payload":null}';

/** A step text whose `last` is the given raw JSON text; everything else is valid. */
function stepWithLast(last: string): string {
  return `{"kind":"step","machine":"upload","last":${last},"after":[],"state":${IDLE}}`;
}

/** A valid live step text with the given raw JSON fields replaced or added. */
function liveStep(overrides: Record<string, string>): string {
  const base: Record<string, string> = {
    from: '"idle"',
    event: '"start"',
    to: '"busy"',
    outcome: '"transition"',
    effects: "[]",
    sent: "[]",
    context: "{}",
    error: "null",
  };
  const merged = { ...base, ...overrides };
  const pairs = Object.entries(merged).map(([key, text]) => `"${key}":${text}`);
  const joined = pairs.join(",");
  return `{${joined}}`;
}

/** The Right step's `last`, or undefined when the text parses to Left. */
function lastOf(text: string): VizLiveStep | undefined {
  const result = parseWatchMessage(text);
  if (!Either.isRight(result)) return undefined;
  const message = result[1];
  return message.kind === "step" ? (message.last ?? undefined) : undefined;
}

describe("parseWatchMessage: edges the contract leaves open", () => {
  it("actor with a non-string region falls back to a valid {map, key}", () => {
    const actor = '{"region":5,"map":"orders","key":"o1"}';
    expect(lastOf(stepWithLast(liveStep({ actor })))?.actor).toStrictEqual({
      map: "orders",
      key: "o1",
    });
  });

  it("an invalid last with an otherwise valid state is Left with only $.last", () => {
    expect(parseWatchMessage(stepWithLast('"x"'))).toEqual(
      Either.left([{ path: "$.last", message: "expected null or object" }]),
    );
  });

  it("a message without dropped is an issue at $.last.message.dropped", () => {
    const message = '{"sender":"a"}';
    expect(parseWatchMessage(stepWithLast(liveStep({ message })))).toEqual(
      Either.left([{ path: "$.last.message.dropped", message: "expected noHandler or null" }]),
    );
  });

  it("a Right message holds only sender and dropped when payload is absent", () => {
    const message = '{"sender":"a","dropped":null}';
    expect(Object.keys(lastOf(stepWithLast(liveStep({ message })))?.message ?? {})).toStrictEqual([
      "sender",
      "dropped",
    ]);
  });

  it("a Right live step has no actor or message key when both are absent", () => {
    const expected: VizLiveStep = JSON.parse(
      '{"from":"idle","event":"start","to":"busy","outcome":"transition","effects":[],"sent":[],"context":{},"error":null}',
    );
    expect(lastOf(stepWithLast(liveStep({})))).toStrictEqual(expected);
  });

  it("a missing state object is Left with $.state, even when machine is valid", () => {
    const text = '{"kind":"step","machine":"upload","last":null,"after":[]}';
    expect(parseWatchMessage(text)).toEqual(
      Either.left([{ path: "$.state", message: "expected object" }]),
    );
  });
});
