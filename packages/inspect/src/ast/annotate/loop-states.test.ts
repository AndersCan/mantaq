import { describe, expect, test } from "vite-plus/test";
import { annotateMachine } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { join } from "node:path";
import { loopStates } from "../../fixtures/loop-states.ts";
import { toVizMachine } from "../../structure/structure.ts";

describe("a loop over states", () => {
  test("each arrow carries the explanation of the link its own state's loop made", () => {
    const machine = annotateMachine(toVizMachine({ id: "loop-states", actor: loopStates }), {
      file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/loop-states.ts"),
      root: EXAMPLE_ROOT,
    });
    const arrows = [];
    for (const edge of machine.edges) {
      if (edge.kind !== "transition") continue;
      arrows.push({
        from: edge.from,
        to: edge.to,
        doc: edge.doc,
        line: edge.explanation?.location?.line,
      });
    }
    expect(arrows).toEqual([
      { from: "a", to: "c", doc: "Moves a and b to c.", line: 16 },
      { from: "b", to: "a", doc: "Moves c and b back to a.", line: 21 },
      { from: "c", to: "a", doc: "Moves c and b back to a.", line: 21 },
    ]);
  });
});
