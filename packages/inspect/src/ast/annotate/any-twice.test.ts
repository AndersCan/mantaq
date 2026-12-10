import { describe, expect, test } from "vite-plus/test";
import { annotateMachine } from "./annotate.ts";
import { anyTwice } from "../../fixtures/any-twice.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { join } from "node:path";
import { toVizMachine } from "../../structure/structure.ts";

describe("the same event twice on m.any()", () => {
  test("the arrow carries the doc and explanation of the later link, the one that runs", () => {
    const machine = annotateMachine(toVizMachine({ id: "anyTwice", actor: anyTwice }), {
      file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/any-twice.ts"),
      root: EXAMPLE_ROOT,
    });
    const arrows = [];
    for (const edge of machine.edges) {
      if (edge.from !== "*") continue;
      arrows.push({
        from: edge.from,
        to: edge.to,
        doc: edge.doc,
        line: edge.explanation?.location?.line,
      });
    }
    expect(arrows).toEqual([
      { from: "*", to: "c", doc: "Goes to c instead: this one runs.", line: 17 },
    ]);
  });
});
