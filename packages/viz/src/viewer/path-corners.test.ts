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

test("a space after a command letter or a comma makes no corner", () => {
  expect(cornersOf("M 0,0 L 10,0")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
  expect(cornersOf("M0, 0 L10,0")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
  expect(cornersOf("M 0 , 0 L 10 , 0")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
});

test("a signed, decimal or exponent coordinate keeps its value with a space after the letter", () => {
  expect(cornersOf("M -5.5,-2e1 L 1,1")).toEqual([
    { x: -5.5, y: -20 },
    { x: 1, y: 1 },
  ]);
});

test("a close-path letter before the next subpath adds no corner, and the next subpath still makes its corner", () => {
  expect(cornersOf("M 0,0 L 10,0 Z M 20,20")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 20, y: 20 },
  ]);
});

test("a space between a corner's numbers makes no corner", () => {
  expect(cornersOf("M 0 0 L 10 0")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
});

test("a closing Z adds no corner", () => {
  expect(cornersOf("M0,0 L10,0 Z")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
  ]);
});

test("a NaN coordinate is kept as a corner value", () => {
  expect(cornersOf("M NaN,0 L10,0")).toEqual([
    { x: Number.NaN, y: 0 },
    { x: 10, y: 0 },
  ]);
});

test("a lone trailing number after a pair makes no corner", () => {
  expect(cornersOf("M0,0 L10")).toEqual([{ x: 0, y: 0 }]);
});

test("a command letter drops a number left unpaired before it", () => {
  expect(cornersOf("M0 L5 Z 7,8")).toEqual([{ x: 7, y: 8 }]);
});

test("H and V move one coordinate and keep the other from the last corner", () => {
  expect(cornersOf("M0,0 L10,5 H20 V30")).toEqual([
    { x: 0, y: 0 },
    { x: 10, y: 5 },
    { x: 20, y: 5 },
    { x: 20, y: 30 },
  ]);
});
