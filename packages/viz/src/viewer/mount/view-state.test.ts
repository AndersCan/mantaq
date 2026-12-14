import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { describe, expect, test } from "vite-plus/test";
import { dropGonePick, initialView } from "./view-state.ts";
import { walkDriver } from "../groups/walk-driver.ts";

const shop = machineOf({
  states: [stateOf("inCart", { initial: true }), stateOf("paying")],
  edges: [
    edgeOf("__initial__", { event: "", to: "inCart", kind: "initial" }),
    edgeOf("inCart", { event: "checkout", to: "paying" }),
  ],
});

/** Following the child "lint" in "jobs" when the app has since removed it. */
function followingRemovedLint(watched: boolean) {
  const { driver } = walkDriver(shop, { guarded: new Set() });
  const view = initialView({}, { events: [] });
  const live = driver.reset();
  view.watched = watched;
  view.live = {
    ...live,
    children: [],
    removed: [{ map: "jobs", key: "lint", state: "running", since: 0, until: 1 }],
  };
  view.picked = { map: "jobs", key: "lint" };
  return view;
}

describe("dropGonePick", () => {
  test("in a watch, a followed child the app removed is dropped and the Step tab says it is gone", () => {
    const view = followingRemovedLint(true);
    dropGonePick(view);
    expect(view.picked).toBeNull();
    expect(view.gone?.key).toBe("lint");
    expect(view.gone?.text).toBe(
      "lint, which you followed, is gone; it was last in running.",
    );
  });

  test("with no watch, a followed child the app removed is dropped and the Step tab says nothing", () => {
    const view = followingRemovedLint(false);
    dropGonePick(view);
    expect(view.picked).toBeNull();
    expect(view.gone).toBeUndefined();
  });
});
