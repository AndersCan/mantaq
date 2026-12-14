import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { describe, expect, test } from "vite-plus/test";
import { stepSender } from "./event-send.ts";
import { initialView } from "./view-state.ts";
import type { VizStep } from "../../schema.ts";
import { walkDriver } from "../groups/walk-driver.ts";

/** inCart -checkout-> paying. */
const shop = machineOf({
  states: [stateOf("inCart", { initial: true }), stateOf("paying")],
  edges: [
    edgeOf("__initial__", { event: "", to: "inCart", kind: "initial" }),
    edgeOf("inCart", { event: "checkout", to: "paying" }),
  ],
});

const checkout: VizStep = { kind: "event", event: "checkout", payload: null };

describe("stepSender", () => {
  test("a watched driver takes no step from the page, and the view does not redraw", () => {
    const { driver } = walkDriver(shop, { guarded: new Set() });
    const watching = { ...driver, watched: () => [] };
    const view = initialView({}, { events: [] });
    const walks: number[] = [];
    stepSender({ view, driver: watching, walked: () => walks.push(1) })(checkout);
    expect(view.live).toBeNull();
    expect(walks).toEqual([]);
  });

  test("an unwatched driver takes the step and the view redraws", () => {
    const { driver } = walkDriver(shop, { guarded: new Set() });
    const view = initialView({}, { events: [] });
    const walks: number[] = [];
    stepSender({ view, driver, walked: () => walks.push(1) })(checkout);
    expect(view.live?.state).toBe("paying");
    expect(walks).toEqual([1]);
  });
});
