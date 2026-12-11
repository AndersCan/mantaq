import { VirtualClock } from "@mantaq/core";
import { toVizMachine } from "../../structure/structure.ts";
import { EXAMPLE_ROOT, exampleTargets } from "../../inspect/examples.ts";
import { checkout } from "../../fixtures/checkout.ts";
import { credit } from "../../fixtures/credit.ts";
import { documented } from "../../fixtures/documented.ts";
import { saga as sagaMachine } from "../../fixtures/saga.ts";
import { loopDynamicWithAny } from "../../fixtures/loop-dynamic-with-any.ts";
import { stateRouting } from "../../fixtures/state-routing.ts";
import type { VizExplanation, VizMachine } from "@mantaq/viz";
import { annotateMachine } from "./annotate.ts";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";

const FIXTURES = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures");

function annotated(id: string, actor: Parameters<typeof toVizMachine>[0]["actor"]): VizMachine {
  return annotateMachine(toVizMachine({ id, actor }), {
    file: join(FIXTURES, `${id}.ts`),
    root: EXAMPLE_ROOT,
  });
}

function analyzed(explanation: VizExplanation | null | undefined) {
  return explanation?.status === "analyzed" ? explanation : undefined;
}

describe("AST: conditional handler (credit)", () => {
  const machine = annotated("credit", credit.create({ clock: VirtualClock() }).actor);
  const apply = machine.edges.find((edge) => edge.event === "apply");

  test("the graph has every declared branch; the AST explains all three", () => {
    const targets = machine.edges.filter((edge) => edge.event === "apply").map((edge) => edge.to);
    expect(targets).toEqual(["approved", "manualReview", "rejected"]);
    const explanation = analyzed(apply?.explanation);
    expect(explanation?.branches).toEqual([
      { conditions: ["score < 600"], target: { kind: "state", state: "rejected" } },
      {
        conditions: ["!(score < 600)", 'amount > 50000 && context.get().tier !== "gold"'],
        target: { kind: "state", state: "manualReview" },
      },
      {
        conditions: ["!(score < 600)", '!(amount > 50000 && context.get().tier !== "gold")'],
        target: { kind: "state", state: "approved" },
      },
    ]);
  });

  test("reads, comparisons, literals and location", () => {
    const explanation = analyzed(apply?.explanation);
    expect({
      location: explanation?.location,
      registration: explanation?.registration,
      payloadReads: explanation?.payloadReads,
      contextReads: explanation?.contextReads,
      comparisons: explanation?.comparisons,
      literals: explanation?.literals,
    }).toEqual({
      location: {
        file: "packages/inspect/src/fixtures/credit.ts",
        line: expect.any(Number),
        column: 14,
      },
      registration: "on",
      payloadReads: ["amount", "score"],
      contextReads: ["tier"],
      comparisons: [
        { source: "payload", path: "score", operator: "<", literal: 600 },
        { source: "payload", path: "amount", operator: ">", literal: 50000 },
        { source: "context", path: "tier", operator: "!==", literal: "gold" },
      ],
      literals: [50000, 600, "gold"],
    });
  });

  test("ternary inside `state:` splits into two branches", () => {
    const decide = machine.edges.find((edge) => edge.event === "decide");
    expect(analyzed(decide?.explanation)?.branches.map((branch) => branch.target)).toEqual([
      { kind: "state", state: "approved" },
      { kind: "state", state: "rejected" },
    ]);
  });

  test("context write with no state change is a stay branch", () => {
    const setTier = machine.edges.find((edge) => edge.event === "setTier");
    const explanation = analyzed(setTier?.explanation);
    expect(explanation?.branches).toEqual([{ conditions: [], target: { kind: "stay" } }]);
    expect(explanation?.contextWrites).toEqual(["tier"]);
    expect(explanation?.payloadReads).toEqual(["tier"]);
  });

  test("handler passed by reference is not analyzed, with a snippet", () => {
    const reset = machine.edges.find((edge) => edge.event === "reset");
    expect(reset?.explanation).toEqual({
      status: "not_analyzed",
      location: expect.objectContaining({
        file: "packages/inspect/src/fixtures/credit.ts",
        line: 57,
        column: 29,
      }),
      reason: "handler `resetHandler` is a reference, not an inline function",
      snippet: "resetHandler",
    });
  });
});

describe("AST: examples", () => {
  test("onAny handler reading live actor state is flagged, explained on the any-state edges", () => {
    const machine = annotated(
      "state-routing",
      stateRouting.create({ clock: VirtualClock() }).actor,
    );
    const back = machine.edges.filter((edge) => edge.event === "back");
    expect(back.map((edge) => edge.from)).toEqual(["*", "*"]);
    for (const edge of back) {
      const explanation = analyzed(edge.explanation);
      expect(explanation?.registration).toBe("onAny");
      expect(explanation?.readsActorState).toBe(true);
    }
    const targets = analyzed(back[0]?.explanation)?.branches.map((branch) => branch.target);
    expect(targets).toEqual([
      { kind: "state", state: "second" },
      { kind: "state", state: "first" },
      { kind: "stay" },
    ]);
  });

  test("checkout back: per-state handlers read no actor state", () => {
    const machine = annotated("checkout", checkout.create({ clock: VirtualClock() }).actor);
    const back = machine.edges.filter((edge) => edge.event === "back");
    expect(back.length).toBe(3);
    for (const edge of back) {
      expect(analyzed(edge.explanation)?.registration).toBe("on");
      expect(analyzed(edge.explanation)?.readsActorState).toBe(false);
    }
  });

  test("saga: specific `on` wins over onAny; payload paths are dotted", () => {
    const machine = annotated("saga", sagaMachine.create({ clock: VirtualClock() }).actor);
    const reserved = machine.edges.find((edge) => edge.event === "INVENTORY_RESERVED");
    expect(analyzed(reserved?.explanation)?.payloadReads).toEqual(["result.reservationId"]);
    expect(analyzed(reserved?.explanation)?.registration).toBe("on");
    const cancel = machine.edges.find((edge) => edge.event === "CANCEL");
    expect(analyzed(cancel?.explanation)?.contextReads).toEqual(["completedSteps"]);
  });

  test("effect and initial edges carry no explanation; every handler edge has one", () => {
    for (const example of exampleTargets()) {
      const machine = annotateMachine(
        toVizMachine({ id: example.id, actor: example.create().actor }),
        { file: example.source, root: EXAMPLE_ROOT },
      );
      for (const edge of machine.edges) {
        const handlerDriven = edge.kind === "transition" || edge.kind === "stay";
        expect(edge.explanation === null).toBe(!handlerDriven);
      }
    }
    // One TypeScript program per example: ~6s on CI runners, past the 5s default.
  }, 30_000);
});

describe("AST: JSDoc becomes doc", () => {
  const machine = annotated("documented", documented.create({ clock: VirtualClock() }).actor);

  test("documented state, event and handler carry their text", () => {
    expect(machine.states.find((state) => state.id === "waiting")?.doc).toBe(
      "Waiting for the visitor.\nShows the welcome screen.",
    );
    expect(machine.events.find((event) => event.id === "start")?.doc).toBe(
      "The visitor pressed start.",
    );
    expect(machine.edges.find((edge) => edge.event === "start")?.doc).toBe(
      "Starting moves on.\n\nNothing is saved yet.",
    );
  });

  test("each link of a chained .on keeps its own doc", () => {
    const docOfEvent = (name: string) => machine.edges.find((edge) => edge.event === name)?.doc;
    expect(docOfEvent("again")).toBe("First of the chain, see waiting.");
    expect(docOfEvent("more")).toBe("Second of the chain.");
    expect(docOfEvent("last")).toBeNull();
  });

  test("a JSDoc above m.effect becomes the doc of the state's effect edge", () => {
    const effectDoc = (name: string) =>
      machine.edges.find((edge) => edge.kind === "effect" && edge.from === name)?.doc;
    expect(effectDoc("waiting")).toBe("Greets the visitor.\n\nPlays a chime.");
    expect(effectDoc("done")).toBeNull();
    expect(effectDoc("idle")).toBe("Counts the hours.\n\nRings the bell.");
    expect(machine.edges.find((edge) => edge.kind === "effect")?.explanation).toBeNull();
  });

  test("undocumented state, event and handler are null", () => {
    expect(machine.states.find((state) => state.id === "done")?.doc).toBeNull();
    expect(machine.events.find((event) => event.id === "finish")?.doc).toBeNull();
    expect(machine.edges.find((edge) => edge.event === "finish")?.doc).toBeNull();
    expect(machine.edges.find((edge) => edge.kind === "initial")?.doc).toBeNull();
  });
});

describe("a loop over non-literal state names beside m.any()", () => {
  test("the any handler serves its event; the loop's event is not analyzed, not given the any handler", () => {
    const machine = annotateMachine(
      toVizMachine({ id: "loop-dynamic-with-any", actor: loopDynamicWithAny }),
      {
        file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/loop-dynamic-with-any.ts"),
        root: EXAMPLE_ROOT,
      },
    );
    const byEvent = new Map<string, string | undefined>();
    for (const edge of machine.edges) {
      if (edge.kind === "transition") byEvent.set(edge.event, edge.explanation?.status);
    }
    expect(byEvent.get("STOP")).toBe("analyzed");
    expect(byEvent.get("GO")).toBe("not_analyzed");
    const stop = machine.edges.find((edge) => edge.event === "STOP");
    expect(stop?.doc).toBe("Stops from any state.");
  });
});
