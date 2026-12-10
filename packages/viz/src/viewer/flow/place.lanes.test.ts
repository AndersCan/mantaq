import { expect, test } from "vite-plus/test";
import { placeFlow, strictlyBetween } from "./place.ts";
import type { Flow } from "./flow.ts";
import type { FlowArrow } from "./place.ts";
import { flowOrder } from "./flow.ts";

interface LayoutOfOptions {
  width: number;
}

function layoutOf(flow: Flow, options: LayoutOfOptions) {
  return placeFlow(flowOrder(flow), { width: options.width });
}

/** Whether two back arrows' lane runs cross: from the point where each leaves its channel onward. */
function crosses(first: FlowArrow, second: FlowArrow): boolean {
  const firstLane = first.points.slice(2);
  const secondLane = second.points.slice(2);
  for (let firstAt = 1; firstAt < firstLane.length; firstAt++) {
    for (let secondAt = 1; secondAt < secondLane.length; secondAt++) {
      const firstFrom = firstLane[firstAt - 1];
      const firstTo = firstLane[firstAt];
      const secondFrom = secondLane[secondAt - 1];
      const secondTo = secondLane[secondAt];
      const firstFlat = firstFrom.y === firstTo.y;
      const secondFlat = secondFrom.y === secondTo.y;
      if (firstFlat === secondFlat) continue;
      const flat = firstFlat ? [firstFrom, firstTo] : [secondFrom, secondTo];
      const upright = firstFlat ? [secondFrom, secondTo] : [firstFrom, firstTo];
      const x = upright[0].x;
      const y = flat[0].y;
      if (
        strictlyBetween({ value: x, low: flat[0].x, high: flat[1].x }) &&
        strictlyBetween({ value: y, low: upright[0].y, high: upright[1].y })
      ) {
        return true;
      }
    }
  }
  return false;
}

test("back lanes nest so that no two of their runs cross", () => {
  const layout = layoutOf(
    {
      machines: ["m0", "m1", "m2"],
      handoffs: [
        { from: "m0", to: "m1", event: "next" },
        { from: "m1", to: "m2", event: "next" },
        { from: "m1", to: "m0", event: "x" },
        { from: "m2", to: "m1", event: "y" },
      ],
    },
    { width: 1000 },
  );
  const backs = layout.arrows.filter((arrow) => arrow.back);
  expect(backs).toHaveLength(2);
  expect(crosses(backs[0], backs[1])).toBe(false);
});
