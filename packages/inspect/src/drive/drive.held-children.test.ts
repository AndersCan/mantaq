import { VirtualClock } from "@mantaq/core";
import { expect, test } from "vite-plus/test";
import { createDriver } from "./drive.ts";
import { kitchen as kitchenMachine } from "../fixtures/kitchen.ts";

function kitchen() {
  const clock = VirtualClock();
  const made = kitchenMachine.create({ clock });
  return { actor: made.actor, clock, made };
}

function tick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

const order = { kind: "event", event: "ORDER_PLACED", payload: { dish: "soup" } } as const;

test("held effects: a cook's work waits in the Step tab instead of running", () => {
  const driver = createDriver({ id: "kitchen", create: kitchen });
  driver.step(order);
  const live = driver.step(order);
  expect(live.waiting).toEqual(["runItems", "runItems"]);
});

test("a cook that leaves names the step it left at", async () => {
  const driver = createDriver({ id: "kitchen", create: kitchen }, { effectMode: "real" });
  driver.step(order);
  driver.step(order);
  await tick();
  driver.step({
    kind: "event",
    event: "orders.WORKERS_RESIZED",
    payload: { count: 1 },
    actor: { region: "orders" },
  });
  driver.step({ kind: "advance", ms: 1000 });
  await tick();
  const live = driver.step({ kind: "advance", ms: 0 });
  expect(live.removed).toEqual([
    { map: "cooks", key: "w2", state: "cooks.free", since: 0, until: 4 },
  ]);
});
