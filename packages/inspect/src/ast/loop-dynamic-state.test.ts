import { describe, expect, test } from "vite-plus/test";
import { join } from "node:path";
import { EXAMPLE_ROOT } from "../examples.ts";
import { analyzeModule } from "./annotate.ts";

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
    expect(goSites).toEqual([null]);
  });
});
