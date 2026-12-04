import { describe, expect, test } from "vite-plus/test";
import { analyzeModule } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../examples.ts";
import { join } from "node:path";

describe("a loop over states whose handler options are not an object literal", () => {
  test("it draws no arrow for the link", () => {
    const [failure, analysis] = analyzeModule({
      file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/loop-options-variable.ts"),
      root: EXAMPLE_ROOT,
    });
    expect(failure).toBeUndefined();
    const goSites = [];
    for (const site of analysis?.sites ?? []) {
      if (site.event === "GO") goSites.push(site.state);
    }
    expect(goSites).toHaveLength(0);
  });
});
