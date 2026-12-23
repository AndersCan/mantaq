import { describe, expect, test } from "vite-plus/test";
import { join } from "node:path";
import { VirtualClock } from "@mantaq/core";
import { annotateMachine } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { toVizMachine } from "../../structure/structure.ts";
import type { VizInput } from "../../structure/structure.ts";
import {
  fan,
  helperA,
  helperDone,
  lamp,
  opaque,
  sales,
  shop,
  twinA,
  twinB,
  withRegion,
} from "../../fixtures/same-state-name.ts";

const FILE = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/same-state-name.ts");
const REGION_LINE = 22;
const ROOT_LINE = 35;
const SHOP_LINE = 71;
const SALES_LINE = 84;
const LAMP_LINE = 109;
const FAN_LINE = 126;

function annotated(input: VizInput) {
  return annotateMachine(toVizMachine(input), { file: FILE, root: EXAMPLE_ROOT });
}

interface ArrowOptions {
  from: string;
  event: string;
}

function explanationOf(machine: ReturnType<typeof annotated>, options: ArrowOptions) {
  const { from, event } = options;
  return machine.edges.find((edge) => edge.from === from && edge.event === event)?.explanation;
}

describe("a state name that two actors of one file both handle", () => {
  test("a region's arrow shows the region's handler and the root's arrow the root's", () => {
    const machine = annotated({ id: "withRegion", actor: withRegion });
    const root = explanationOf(machine, { from: "idle", event: "go" });
    const region = explanationOf(machine, { from: "child.idle", event: "go" });
    expect([root?.location?.line, region?.location?.line]).toEqual([ROOT_LINE, REGION_LINE]);
  });

  test("two machines with the same states each show the handler written in their own machine", () => {
    const clock = VirtualClock();
    for (const [made, line] of [
      [lamp, LAMP_LINE],
      [fan, FAN_LINE],
    ] as const) {
      const machine = annotated({ id: made.id, actor: made.create({ clock }).actor });
      expect(explanationOf(machine, { from: "idle", event: "toggle" })?.location?.line).toBe(line);
    }
  });

  test("two factories with the same states make the arrow not analyzed, naming the reason", () => {
    for (const [id, actor] of [
      ["twinA", twinA],
      ["twinB", twinB],
    ] as const) {
      expect(
        explanationOf(annotated({ id: id, actor }), { from: "idle", event: "reset" }),
      ).toMatchObject({
        status: "not_analyzed",
        reason: `handlers for (idle, reset) found in more than one actor of packages/inspect/src/fixtures/same-state-name.ts`,
      });
    }
  });
});

describe("handlers that a helper function registers", () => {
  test("two helpers for the same state and event make the arrow not analyzed", () => {
    for (const [id, actor] of [
      ["helperA", helperA],
      ["helperDone", helperDone],
    ] as const) {
      const machine = annotated({ id, actor });
      expect(explanationOf(machine, { from: "idle", event: "wire" })?.status).toBe("not_analyzed");
    }
  });
});

describe("a state name with a dot", () => {
  test("the handler of the dotted state is found", () => {
    const machine = annotated({ id: "shop", actor: shop });
    expect(explanationOf(machine, { from: "cart.open", event: "pay" })?.location?.line).toBe(
      SHOP_LINE,
    );
  });
});

describe("a chain started from a const", () => {
  test("the handler linked through the const is found", () => {
    const machine = annotated({ id: "sales", actor: sales });
    expect(explanationOf(machine, { from: "idle", event: "quote" })?.location?.line).toBe(
      SALES_LINE,
    );
  });
});

describe("a link whose options are a variable", () => {
  test("the arrow is explained as not a plain handler, not as missing", () => {
    const machine = annotated({ id: "opaque", actor: opaque });
    expect(explanationOf(machine, { from: "idle", event: "hold" })).toMatchObject({
      status: "not_analyzed",
      reason: "handler is not a plain property",
    });
  });
});
