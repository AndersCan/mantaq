// @vitest-environment happy-dom
import { describe, expect, test } from "vite-plus/test";
import { VIZ_SCHEMA_VERSION, type VizMachine } from "../schema.ts";
import { Either } from "@mantaq/utils";
import { join } from "node:path";
import { mountViewer } from "./viewer.ts";
import { parseViz } from "../validate.ts";
import { readFileSync } from "node:fs";

// justus apps/web/src/machines/people-machine.ts, built with inspectFile.
const people: VizMachine[] = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures", "people-machine.json"), "utf8"),
);

// Layout works in machine units; the 632x464 window only sets the drawn size, so no size is passed.
describe("people machine", () => {
  test("the fixture is a valid viz document", () => {
    const text = JSON.stringify({ schemaVersion: VIZ_SCHEMA_VERSION, machines: people });
    expect(Either.isRight(parseViz(text))).toBe(true);
  });

  test("lays out with no overlapping parts", () => {
    const root = document.createElement("div");
    mountViewer(root, { schemaVersion: VIZ_SCHEMA_VERSION, machines: people }, {});
    const svg = root.querySelector("svg[aria-label='machine people']");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("data-overlaps")).toBeNull();
  });
});
