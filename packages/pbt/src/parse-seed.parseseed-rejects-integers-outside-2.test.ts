import { parseSeed } from "./parse-seed.ts";
import { Either } from "@mantaq/utils";
import { describe, expect, test } from "vite-plus/test";

describe("parseSeed beyond the safe integer range", () => {
  test("rejects an integer that is not exactly representable instead of rounding it", () => {
    const raw = "9007199254740993";
    const result = parseSeed(raw);
    expect(Either.getRight(result)).toBeUndefined();
    expect(Either.getLeft(result)).toEqual({
      kind: "invalid-seed",
      raw,
      message: `MANTAQ_SEED must be an integer, got ${JSON.stringify(raw)}`,
    });
  });
});
