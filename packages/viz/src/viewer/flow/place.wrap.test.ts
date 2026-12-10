// @vitest-environment happy-dom
import { describe, expect, test } from "vite-plus/test";
import { BOARD_PX_PER_UNIT } from "../graph.ts";
import type { Flow } from "./flow.ts";
import { flowOrder } from "./flow.ts";
import { placeFlow } from "./place.ts";
import { textWidth } from "../layout.ts";

const LONG_EVENT = "payment_authorization_failed_retry_later";

const longLoop: Flow = {
  machines: ["alpha", "beta", "gamma"],
  handoffs: [
    { from: "alpha", to: "beta", event: LONG_EVENT },
    { from: "beta", to: "gamma", event: LONG_EVENT },
    { from: "gamma", to: "alpha", event: "loop" },
  ],
};

const shortLoop: Flow = {
  machines: ["alpha", "beta", "gamma"],
  handoffs: [
    { from: "alpha", to: "beta", event: "paid" },
    { from: "beta", to: "gamma", event: "packed" },
    { from: "gamma", to: "alpha", event: "loop" },
  ],
};

describe("flow labels wrap to the width asked for", () => {
  test("a long event label keeps the flow within a 300 px canvas", () => {
    const layout = placeFlow(flowOrder(longLoop), { width: 300 / BOARD_PX_PER_UNIT });
    expect(layout.width * BOARD_PX_PER_UNIT).toBeLessThanOrEqual(300);
  });

  test("a wrapped label's lines join back to the full label and each line fits", () => {
    const layout = placeFlow(flowOrder(longLoop), { width: 300 / BOARD_PX_PER_UNIT });
    const wrapped = layout.arrows.find((arrow) => arrow.text === LONG_EVENT);
    expect(wrapped?.lines.length).toBeGreaterThan(1);
    expect(wrapped?.lines.join("")).toBe(LONG_EVENT);
    for (const line of wrapped?.lines ?? []) {
      expect(textWidth(line)).toBeLessThanOrEqual(layout.width);
    }
  });

  test("a label that fits keeps its one line and its text", () => {
    const layout = placeFlow(flowOrder(shortLoop), { width: 300 / BOARD_PX_PER_UNIT });
    for (const arrow of layout.arrows) {
      expect(arrow.lines).toEqual([arrow.text]);
    }
  });
});
