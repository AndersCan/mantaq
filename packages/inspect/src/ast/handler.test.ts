import { VirtualClock } from "@mantaq/core";
import type { VizExplanation, VizMachine } from "@mantaq/viz";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { handlerShapes } from "../fixtures/handler-shapes.ts";
import { toVizMachine } from "../structure/structure.ts";
import { annotateMachine } from "./annotate/annotate.ts";

const machine: VizMachine = annotateMachine(
  toVizMachine({
    id: "handler-shapes",
    actor: handlerShapes.create({ clock: VirtualClock() }).actor,
  }),
  {
    file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/handler-shapes.ts"),
    root: EXAMPLE_ROOT,
  },
);

function analyzed(event: string): Extract<VizExplanation, { status: "analyzed" }> | undefined {
  const found = machine.edges.find((edge) => edge.event === event)?.explanation;
  return found?.status === "analyzed" ? found : undefined;
}

describe("handler branches after an if", () => {
  test("a statement after an if whose then-arm returns is reached only when the test is false", () => {
    const explanation = analyzed("ifThenReturns");
    expect(explanation?.branches).toEqual([
      { conditions: ["e.payload.ok"], target: { kind: "state", state: "a" } },
      { conditions: ["!(e.payload.ok)"], target: { kind: "state", state: "b" } },
    ]);
  });

  test("a statement after an if whose else-arm returns is reached only when the test is true", () => {
    const explanation = analyzed("ifElseReturns");
    expect(explanation?.branches).toEqual([
      { conditions: ["!(e.payload.ok)"], target: { kind: "state", state: "a" } },
      { conditions: ["e.payload.ok"], target: { kind: "state", state: "b" } },
    ]);
  });

  test("falling off the end after a guarded return keeps the guard on the stay", () => {
    const explanation = analyzed("fallsOff");
    expect(explanation?.branches).toEqual([
      { conditions: ["e.payload.ok"], target: { kind: "state", state: "a" } },
      { conditions: ["!(e.payload.ok)"], target: { kind: "stay" } },
    ]);
  });

  test("a throw ends its path without a stay and guards what follows", () => {
    const explanation = analyzed("throwsFirst");
    expect(explanation?.branches).toEqual([
      { conditions: ["!(e.payload.ok)"], target: { kind: "state", state: "a" } },
    ]);
  });
});

describe("handler branches after an if whose arms only sometimes return", () => {
  test.each([
    { event: "nestedGuard", after: "!(e.payload.ok) || !(e.payload.amount > 5)" },
    { event: "nestedElse", after: "e.payload.ok || !(e.payload.amount > 5)" },
    {
      event: "bothArms",
      after:
        "e.payload.ok && !(e.payload.amount > 5) || !(e.payload.ok) && (!(e.payload.amount > 9 || e.payload.amount < 1))",
    },
  ])("$event: what follows holds only when neither return was taken", ({ event, after }) => {
    expect(analyzed(event)?.branches.at(-1)?.conditions).toEqual([after]);
  });
});

describe("handler returned literals", () => {
  test("a returned object that spreads with no state is unresolved, with its text", () => {
    expect(analyzed("spreadOnly")?.branches).toEqual([
      { conditions: [], target: { kind: "unresolved", text: "{ ...toA }" } },
    ]);
  });

  test("a spread after the state may override it, so the target is unresolved", () => {
    expect(analyzed("spreadAfterState")?.branches).toEqual([
      { conditions: [], target: { kind: "unresolved", text: "{ state: a, ...extra }" } },
    ]);
  });

  test("a spread before the state does not hide it", () => {
    expect(analyzed("spreadBeforeState")?.branches).toEqual([
      { conditions: [], target: { kind: "state", state: "a" } },
    ]);
  });

  test("a computed key makes the returned literal unresolved", () => {
    expect(analyzed("computedKey")?.branches).toEqual([
      { conditions: [], target: { kind: "unresolved", text: "{ [stateKey]: a }" } },
    ]);
  });

  test("a wrapped returned literal (as const) is read as its object", () => {
    expect(analyzed("wrappedReturn")?.branches).toEqual([
      { conditions: [], target: { kind: "state", state: "a" } },
    ]);
  });

  test("a parenthesized ternary inside state gives one branch per arm", () => {
    expect(analyzed("wrappedState")?.branches).toEqual([
      { conditions: ["e.payload.ok"], target: { kind: "state", state: "a" } },
      { conditions: ["!(e.payload.ok)"], target: { kind: "state", state: "b" } },
    ]);
  });

  test("a nested ternary in state gives one branch per arm", () => {
    expect(analyzed("nestedTernary")?.branches).toEqual([
      { conditions: ["e.payload.x"], target: { kind: "state", state: "a" } },
      { conditions: ["!(e.payload.x)", "e.payload.y"], target: { kind: "state", state: "b" } },
      { conditions: ["!(e.payload.x)", "!(e.payload.y)"], target: { kind: "state", state: "c" } },
    ]);
  });
});

describe("payload reads through destructuring", () => {
  test.each([
    ["e.payload", "directRead"],
    ["a destructured event parameter", "destructuredParam"],
    ["a nested payload pattern in the parameter", "nestedParam"],
    ["an aliased payload in the parameter", "aliasedParam"],
    ["a const destructuring of the event", "constDestructured"],
  ])("%s reads the amount field of the payload", (_, event) => {
    const explanation = analyzed(event);
    expect({
      payloadReads: explanation?.payloadReads,
      comparisons: explanation?.comparisons,
    }).toEqual({
      payloadReads: ["amount"],
      comparisons: [{ source: "payload", path: "amount", operator: ">", literal: 5 }],
    });
  });

  test("a field with a default value and a field read through the rest of the pattern are payload reads", () => {
    expect(analyzed("restAndDefault")?.payloadReads).toEqual(["amount", "ok"]);
  });
});
