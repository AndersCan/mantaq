import { joinPassing } from "./layout.ts";
import { expect, test } from "vite-plus/test";

const held = { left: 0, right: 100, top: 100, bottom: 200 };

test("a message box that starts above the content widens it upward only", () => {
  const joined = joinPassing({
    held,
    passing: [{ left: 0, right: 100, top: 50, bottom: 600 }],
  });
  expect(joined).toEqual({ left: 0, right: 100, top: 50, bottom: 200 });
});

test("a message box that starts close below the content joins it", () => {
  const joined = joinPassing({
    held,
    passing: [{ left: 0, right: 140, top: 205, bottom: 260 }],
  });
  expect(joined).toEqual({ left: 0, right: 140, top: 100, bottom: 260 });
});

test("a message box that runs clear below the content stays out", () => {
  const joined = joinPassing({
    held,
    passing: [{ left: 0, right: 100, top: 400, bottom: 460 }],
  });
  expect(joined).toEqual(held);
});
