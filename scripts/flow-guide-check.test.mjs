import assert from "node:assert/strict";
import { flowGuideFailures } from "./lib/flow-guide-check.mjs";
import { test } from "node:test";

test("a tab that cannot open becomes one failure, not a throw", async () => {
  const browser = {
    newPage() {
      return Promise.reject(new Error("browser closed"));
    },
  };
  const failures = await flowGuideFailures({ browser, origin: "http://localhost", base: "/" });
  assert.deepEqual(failures, ["design page: could not open a tab: browser closed"]);
});
