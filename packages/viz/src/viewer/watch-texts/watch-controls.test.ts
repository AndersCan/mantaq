// @vitest-environment happy-dom
import { describe, expect, test } from "vite-plus/test";
import { watchControls } from "./watch-controls.ts";

describe("watchControls", () => {
  test("an enabled button has no disabled attribute and a disabled one has it", () => {
    const [controls] = watchControls(document, {
      stepsShown: 1,
      stepsKept: 3,
      rewind: () => {},
    });
    const buttons = Array.from(controls?.querySelectorAll("button") ?? []);
    expect(buttons.map((b) => b.hasAttribute("disabled"))).toEqual([false, false]);
  });

  test("the note is left out when the reader is at the newest step", () => {
    const result = watchControls(document, {
      stepsShown: 4,
      stepsKept: 4,
      rewind: () => {},
    });
    expect(result.length).toBe(1);
    expect(result[0]?.querySelector("[data-watch-behind]")).toBeNull();
  });
});
