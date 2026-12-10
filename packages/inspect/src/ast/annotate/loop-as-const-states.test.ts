import { describe, expect, test } from "vite-plus/test";
import { annotateMachine } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { join } from "node:path";
import { loopAsConstStates } from "../../fixtures/loop-as-const-states.ts";
import { toVizMachine } from "../../structure/structure.ts";

describe("a loop over an as const array of states", () => {
  test("each arrow carries the handler of the loop its own state is registered in", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "loop-as-const-states", actor: loopAsConstStates }),
      {
        file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/loop-as-const-states.ts"),
        root: EXAMPLE_ROOT,
      },
    );
    const arrows = [];
    for (const edge of machine.edges) {
      if (edge.kind !== "transition") continue;
      arrows.push({
        from: edge.from,
        to: edge.to,
        doc: edge.doc,
        line: edge.explanation?.location?.line,
        status: edge.explanation?.status,
      });
    }
    expect(arrows).toEqual([
      { from: "a", to: "c", doc: "Moves a and b to c.", line: 16, status: "analyzed" },
      { from: "b", to: "c", doc: "Moves a and b to c.", line: 16, status: "analyzed" },
      { from: "c", to: "a", doc: "Moves c back to a.", line: 21, status: "analyzed" },
    ]);
  });
});
