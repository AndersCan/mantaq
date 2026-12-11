import { describe, expect, test, vi } from "vite-plus/test";

describe("config seed validation", () => {
  test("throws at load when MANTAQ_SEED is not an integer", async () => {
    vi.resetModules();
    vi.doMock("./env.ts", () => ({ seedEnvironment: "abc" }));
    await expect(import("./config.ts")).rejects.toThrow(
      'MANTAQ_SEED must be an integer, got "abc"',
    );
    vi.doUnmock("./env.ts");
  });
});
