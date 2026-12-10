// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { partKeyOf } from "./parts.ts";
import { flowOfBoard } from "./flow/flow.ts";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { renderBoard } from "./graph.ts";
import type { VizMachine } from "../schema.ts";

const whole: VizMachine = JSON.parse(
  readFileSync(join(import.meta.dirname, "reference", "justus-whole-app.json"), "utf8"),
);

test("a machine whose id equals an actor's name draws one box per part", () => {
  const machine: VizMachine = { ...whole, id: "sync", actors: ["sync", "reach", "folders"] };
  const svg = renderBoard(document, {
    flow: flowOfBoard(machine),
    width: 800,
    open: () => undefined,
    partKey: (name) => partKeyOf({ machine, name }),
  });
  const keys = [...svg.querySelectorAll<SVGGElement>("g.part")].map((box) =>
    box.getAttribute("data-part"),
  );
  expect(keys).toHaveLength(4);
  expect(keys).toEqual(expect.arrayContaining(["", "sync", "reach", "folders"]));
});
