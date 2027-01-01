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
