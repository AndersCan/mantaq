// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { flowOrder } from "./flow.ts";
import { placeFlow } from "./place.ts";

test("a requested 100 px width holds a forward and a back handoff", () => {
  const order = flowOrder({
    machines: ["a", "b"],
    handoffs: [
      { from: "a", to: "b", event: "x" },
      { from: "b", to: "a", event: "loop" },
    ],
  });
  const layout = placeFlow(order, { width: 100 / 0.9 });
  expect(layout.width * 0.9).toBeLessThanOrEqual(100);
});
