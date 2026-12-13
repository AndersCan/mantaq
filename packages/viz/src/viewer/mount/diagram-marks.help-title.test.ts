// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { groupedCheckout } from "../groups/shop-machines.ts";
import { walkDriver } from "../groups/walk-driver.ts";
import { mountViewer } from "../viewer.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";

test("a ? in diagram-only mode has the same hover title as its label", () => {
  const shop = groupedCheckout();
  const root = document.createElement("div");
  document.body.append(root);
  const { driver } = walkDriver(shop, { guarded: new Set() });
  mountViewer(
    root,
    { schemaVersion: VIZ_SCHEMA_VERSION, machines: [shop] },
    { driver, diagramOnly: true },
  );
  const helps = [...root.querySelectorAll("g.edge-help")];
  expect(
    helps.map((help) => ({
      label: help.getAttribute("aria-label"),
      title: help.querySelector(":scope > title")?.textContent,
    })),
  ).toEqual(
    helps.map((help) => {
      const label = help.getAttribute("aria-label");
      return { label, title: label };
    }),
  );
  expect(helps.every((help) => help.getAttribute("aria-label")?.startsWith("Why "))).toBe(true);
});
