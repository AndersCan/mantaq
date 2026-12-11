import { VirtualClock } from "@mantaq/core";
import { sketchDraft as sketch } from "./sketch.ts";
import { expect, test } from "vite-plus/test";

test("the sketch starts idle", () => {
  expect(sketch.create({ clock: VirtualClock() }).actor.state.name).toBe("idle");
});
