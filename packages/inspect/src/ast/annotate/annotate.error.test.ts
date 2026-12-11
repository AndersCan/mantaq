import { VirtualClock } from "@mantaq/core";
import { toVizMachine } from "../../structure/structure.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { credit } from "../../fixtures/credit.ts";
import { switchy } from "../../fixtures/switchy.ts";
import { loopAsConstStates } from "../../fixtures/loop-as-const-states.ts";
import { loopDynamicState } from "../../fixtures/loop-dynamic-state.ts";
import { annotateMachine } from "./annotate.ts";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";

const FIXTURES = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures");

describe("AST never fails the run", () => {
  test("missing source: handler edges become not_analyzed with the reason", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "credit", actor: credit.create({ clock: VirtualClock() }).actor }),
      {
        file: join(FIXTURES, "does-not-exist.ts"),
        root: EXAMPLE_ROOT,
      },
    );
    const handlerEdges = machine.edges.filter((edge) => edge.kind === "transition");
    expect(handlerEdges.length).toBeGreaterThan(0);
    for (const edge of handlerEdges) {
      expect(edge.explanation).toEqual({
        status: "not_analyzed",
        location: null,
        reason: expect.stringMatching(/^source not found: /),
        snippet: null,
      });
    }
  });

  test("returns inside a switch: not analyzed, with snippet, never guessed", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "switchy", actor: switchy.create({ clock: VirtualClock() }).actor }),
      {
        file: join(FIXTURES, "switchy.ts"),
        root: EXAMPLE_ROOT,
      },
    );
    const dial = machine.edges.find((edge) => edge.event === "dial");
    expect(dial?.explanation?.status).toBe("not_analyzed");
    if (dial?.explanation?.status !== "not_analyzed") return;
    expect(dial.explanation.reason).toMatch(/unsupported control flow/);
    expect(dial.explanation.snippet).toMatch(/^\(event\) => \{/);
  });

  test("source without a matching registration: not_analyzed names the pair", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "credit", actor: credit.create({ clock: VirtualClock() }).actor }),
      {
        file: join(FIXTURES, "switchy.ts"),
        root: EXAMPLE_ROOT,
      },
    );
    const apply = machine.edges.find((edge) => edge.event === "apply");
    expect(apply?.explanation).toEqual({
      status: "not_analyzed",
      location: null,
      reason:
        "no m.state(idle).on(apply) or m.any().on(apply) found in packages/inspect/src/fixtures/switchy.ts",
      snippet: null,
    });
  });
});

describe("a loop over states whose names are not literals", () => {
  test("its arrows are not analyzed with the reason, never another state's handler", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "loop-dynamic-state", actor: loopDynamicState }),
      {
        file: join(FIXTURES, "loop-dynamic-state.ts"),
        root: EXAMPLE_ROOT,
      },
    );
    const arrows = [];
    for (const edge of machine.edges) {
      if (edge.kind !== "transition") continue;
      arrows.push({
        from: edge.from,
        status: edge.explanation?.status,
        reason: edge.explanation?.status === "not_analyzed" ? edge.explanation.reason : "",
      });
    }
    expect(arrows).toEqual([
      {
        from: "a",
        status: "not_analyzed",
        reason: expect.stringContaining("give each state a literal name"),
      },
      {
        from: "named at runtime",
        status: "not_analyzed",
        reason: expect.stringContaining("give each state a literal name"),
      },
    ]);
  });

  test("a state no registration names keeps the plain reason beside a literal loop", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "loop-as-const-states", actor: loopAsConstStates }),
      { file: join(FIXTURES, "loop-as-const-states.ts"), root: EXAMPLE_ROOT },
    );
    const [edge] = machine.edges.filter((candidate) => candidate.kind === "transition");
    const stray = { ...edge, from: "zz" };
    const [annotated] = annotateMachine(
      { ...machine, edges: [stray] },
      {
        file: join(FIXTURES, "loop-as-const-states.ts"),
        root: EXAMPLE_ROOT,
      },
    ).edges;
    expect(annotated?.explanation?.status === "not_analyzed" && annotated.explanation.reason).toBe(
      "no m.state(zz).on(GO) or m.any().on(GO) found in packages/inspect/src/fixtures/loop-as-const-states.ts",
    );
  });

  test("an event no loop registers keeps the plain reason", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "loop-dynamic-state", actor: loopDynamicState }),
      {
        file: join(FIXTURES, "loop-dynamic-state.ts"),
        root: EXAMPLE_ROOT,
      },
    );
    const [edge] = machine.edges.filter((candidate) => candidate.kind === "transition");
    const stray = { ...edge, event: "OTHER" };
    const [annotated] = annotateMachine(
      { ...machine, edges: [stray] },
      {
        file: join(FIXTURES, "loop-dynamic-state.ts"),
        root: EXAMPLE_ROOT,
      },
    ).edges;
    expect(annotated?.explanation?.status).toBe("not_analyzed");
    expect(annotated?.explanation?.status === "not_analyzed" && annotated.explanation.reason).toBe(
      "no m.state(a).on(OTHER) or m.any().on(OTHER) found in packages/inspect/src/fixtures/loop-dynamic-state.ts",
    );
  });
});
