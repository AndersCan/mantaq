import { expect, test } from "vite-plus/test";
import { flowOrder } from "./flow.ts";

test("orders handoffs between the same pair by event code point, not by locale", () => {
  const order = flowOrder({
    machines: ["a", "b"],
    handoffs: [
      { from: "a", to: "b", event: "ä" },
      { from: "a", to: "b", event: "z" },
    ],
  });
  expect(order.forward.map((handoff) => handoff.event)).toEqual(["z", "ä"]);
});
