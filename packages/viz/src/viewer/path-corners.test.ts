import { expect, test } from "vite-plus/test";
import { cornersOf } from "./path-corners.ts";

test("an empty path has no corners", () => {
  expect(cornersOf("")).toEqual([]);
});

test("the spaces around and between corners make no corner", () => {
  expect(cornersOf(" M0,0  L10,0 ")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
});

test("a path with line breaks or tabs between corners reads the same corners", () => {
  expect(cornersOf("\n  M0,0 L10,0\n")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
});
