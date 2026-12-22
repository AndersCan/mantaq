import { describe, expect, test } from "vite-plus/test";
import { join } from "node:path";
import { VirtualClock } from "@mantaq/core";
import { annotateMachine } from "./annotate.ts";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { toVizMachine } from "../../structure/structure.ts";
import {
  fan,
  lamp,
  opaque,
  sales,
  shop,
  twinA,
  twinB,
  withRegion,
} from "../../fixtures/same-state-name.ts";

const FILE = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/same-state-name.ts");
const REGION_LINE = 20;
const ROOT_LINE = 33;
const SHOP_LINE = 69;
const SALES_LINE = 82;
const LAMP_LINE = 107;
const FAN_LINE = 124;

function annotated(id: string, actor: Parameters<typeof toVizMachine>[0]["actor"]) {
  return annotateMachine(toVizMachine({ id, actor }), { file: FILE, root: EXAMPLE_ROOT });
}

function arrow(machine: ReturnType<typeof annotated>, from: string, event: string) {
  const found = machine.edges.find((edge) => edge.from === from && edge.event === event);
  if (found === undefined) throw new Error(`no arrow ${from} ${event}`);
  return found;
}

describe("a state name that two actors of one file both handle", () => {
  test("a region's arrow shows the region's handler and the root's arrow the root's", () => {
    const machine = annotated("withRegion", withRegion);
    expect(arrow(machine, "idle", "go").explanation?.location?.line).toBe(ROOT_LINE);
    expect(arrow(machine, "child.idle", "go").explanation?.location?.line).toBe(REGION_LINE);
  });

  test("two machines with the same states each show the handler written in their own machine", () => {
    const clock = VirtualClock();
    for (const [made, line] of [
      [lamp, LAMP_LINE],
      [fan, FAN_LINE],
    ] as const) {
      const machine = annotated(made.id, made.create({ clock }).actor);
      expect(arrow(machine, "idle", "toggle").explanation?.location?.line).toBe(line);
    }
  });

  test("two factories with the same states make the arrow not analyzed, naming the reason", () => {
    for (const [id, actor] of [
      ["twinA", twinA],
      ["twinB", twinB],
    ] as const) {
      expect(arrow(annotated(id, actor), "idle", "reset").explanation).toMatchObject({
        status: "not_analyzed",
        reason: `handlers for (idle, reset) found in more than one actor of packages/inspect/src/fixtures/same-state-name.ts`,
      });
    }
  });
});

describe("a state name with a dot", () => {
  test("the handler of the dotted state is found", () => {
    const machine = annotated("shop", shop);
    expect(arrow(machine, "cart.open", "pay").explanation?.location?.line).toBe(SHOP_LINE);
  });
});

describe("a chain started from a const", () => {
  test("the handler linked through the const is found", () => {
    const machine = annotated("sales", sales);
    expect(arrow(machine, "idle", "quote").explanation?.location?.line).toBe(SALES_LINE);
  });
});

describe("a link whose options are a variable", () => {
  test("the arrow is explained as not a plain handler, not as missing", () => {
    const machine = annotated("opaque", opaque);
    expect(arrow(machine, "idle", "hold").explanation).toMatchObject({
      status: "not_analyzed",
      reason: "handler is not a plain property",
    });
  });
});
