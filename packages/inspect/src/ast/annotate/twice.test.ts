import { describe, expect, test } from "vite-plus/test";
import { annotateMachine } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { join } from "node:path";
import { toVizMachine } from "../../structure/structure.ts";
import { twice } from "../../fixtures/twice.ts";

describe("the same event twice on one state", () => {
  test("the arrow carries the doc and explanation of the later link, the one that runs", () => {
    const machine = annotateMachine(toVizMachine({ id: "twice", actor: twice }), {
      file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/twice.ts"),
      root: EXAMPLE_ROOT,
    });
    const arrows = [];
    for (const edge of machine.edges) {
      if (edge.from !== "a") continue;
      arrows.push({
        from: edge.from,
        to: edge.to,
        doc: edge.doc,
        line: edge.explanation?.location?.line,
      });
    }
    expect(arrows).toEqual([
      { from: "a", to: "c", doc: "Goes to c instead: this one runs.", line: 17 },
    ]);
  });
});
