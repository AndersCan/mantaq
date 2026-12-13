import { parseSeed } from "./parse-seed.ts";
import { Either } from "@mantaq/utils";
import { describe, expect, test } from "vite-plus/test";

describe("parseSeed whitespace input", () => {
  test("rejects a whitespace-only value instead of reading it as seed 0", () => {
    const result = parseSeed("   ");
    expect(Either.getRight(result)).toBeUndefined();
    expect(Either.getLeft(result)).toEqual({
      kind: "invalid-seed",
      raw: "   ",
      message: `MANTAQ_SEED must be an integer, got ${JSON.stringify("   ")}`,
    });
  });
});
