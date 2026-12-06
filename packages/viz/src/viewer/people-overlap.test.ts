// @vitest-environment happy-dom
import { describe, expect, test } from "vite-plus/test";
import { VIZ_SCHEMA_VERSION, type VizMachine } from "../schema.ts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mountViewer } from "./viewer.ts";

// justus apps/web/src/machines/people-machine.ts, built with inspectFile.
const people: VizMachine[] = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures", "people-machine.json"), "utf8"),
);

describe("people machine at 632x464", () => {
  test("lays out with no overlapping parts", () => {
    const root = document.createElement("div");
    mountViewer(root, { schemaVersion: VIZ_SCHEMA_VERSION, machines: people }, {});
    const svg = root.querySelector("svg[aria-label='machine people']");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("data-overlaps")).toBeNull();
  });
});
