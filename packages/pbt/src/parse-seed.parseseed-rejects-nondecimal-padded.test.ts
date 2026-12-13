import { parseSeed } from "./parse-seed.ts";
import { Either } from "@mantaq/utils";
import { describe, expect, test } from "vite-plus/test";

describe("parseSeed rejects non-decimal and padded numeric forms", () => {
  test.each(["1e3", "0x1F", " 7 ", "3.", "0b101", "1_000", "Infinity"])(
    "rejects %j instead of coercing it through Number()",
    (raw) => {
      const result = parseSeed(raw);
      expect(Either.getRight(result)).toBeUndefined();
      expect(Either.getLeft(result)).toEqual({
        kind: "invalid-seed",
        raw,
        message: `MANTAQ_SEED must be an integer, got ${JSON.stringify(raw)}`,
      });
    },
  );

  test("still accepts a signed decimal integer", () => {
    expect(Either.getRight(parseSeed("+5"))).toBe(5);
    expect(Either.getRight(parseSeed("-12"))).toBe(-12);
  });
});
