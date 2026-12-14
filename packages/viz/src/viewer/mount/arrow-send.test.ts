import { describe, expect, test } from "vite-plus/test";
import { arrowSend } from "./arrow-send.ts";
import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { initialView } from "./view-state.ts";
import { walkDriver } from "../groups/walk-driver.ts";

const shop = machineOf({
  states: [stateOf("inCart", { initial: true }), stateOf("paying")],
  edges: [
    edgeOf("__initial__", { event: "", to: "inCart", kind: "initial" }),
    edgeOf("inCart", { event: "checkout", to: "paying" }),
  ],
});

function contextOf(watched: boolean) {
  const { driver } = walkDriver(shop, { guarded: new Set() });
  const view = initialView({}, { events: [] });
  view.live = driver.reset();
  const watching = { ...driver, watched: () => [] };
  return { machine: shop, view, driver: watched ? watching : driver };
}

const checkout = shop.edges.find((edge) => edge.event === "checkout");

describe("arrowSend", () => {
  test("an unwatched walk sends the arrow its event", () => {
    if (checkout === undefined) throw new Error("no checkout edge");
    expect(arrowSend(contextOf(false), checkout).kind).toBe("send");
  });

  test("a watched driver takes no step from the page, so the arrow sends nothing", () => {
    if (checkout === undefined) throw new Error("no checkout edge");
    expect(arrowSend(contextOf(true), checkout)).toEqual({ kind: "none" });
  });
});
