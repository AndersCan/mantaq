import { describe, expect, test } from "vite-plus/test";
import { analyzeModule } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { join } from "node:path";

describe("a loop over states with a state name that is not a literal", () => {
  test("its one registration has no state name, as before", () => {
    const [failure, analysis] = analyzeModule({
      file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/loop-dynamic-state.ts"),
      root: EXAMPLE_ROOT,
    });
    expect(failure).toBeUndefined();
    const goSites = [];
    for (const site of analysis?.sites ?? []) {
      if (site.event === "GO") goSites.push(site.state);
    }
    expect(goSites).toHaveLength(1);
    expect(goSites[0]).toBeNull();
  });
});
