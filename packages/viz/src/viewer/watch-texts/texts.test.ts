import { describe, expect, test } from "vite-plus/test";
import { drawFailedText } from "./texts.ts";

describe("drawFailedText", () => {
  test("names the machine and the error's message", () => {
    expect(drawFailedText({ machine: "pull", message: "no layout" })).toBe(
      "This page could not draw pull: no layout.",
    );
  });
});
