// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import { createStatusLine } from "./status-line.ts";

const SOURCE = "https://app.example.test/watch";
const AT = new Date(2026, 11, 13, 9, 5, 7);

test("a line that went quiet is removed, and returns to the first child when news returns", () => {
  const root = document.createElement("div");
  const line = createStatusLine(root, { source: SOURCE, now: () => AT });
  line.take({ kind: "unreadable", issues: [] });
  const first = root.children[0];
  line.take({ kind: "open", viz: { schemaVersion: VIZ_SCHEMA_VERSION, machines: [] } });
  expect(Array.from(root.children)).toEqual([]);
  root.append(document.createElement("span"));
  line.take({ kind: "unreadable", issues: [] });
  expect(Array.from(root.children, (child) => child === first)).toEqual([true, false]);
});

test("failed() puts the machine and message in the text, set as text", () => {
  const root = document.createElement("div");
  const line = createStatusLine(root, { source: SOURCE, now: () => AT });
  line.showDrawFailure({ machine: "<i>cart</i>", message: "bad <b>" });
  expect(Array.from(root.children, (child) => child.textContent)).toEqual([
    "This page could not draw <i>cart</i>: bad <b>.",
  ]);
});
