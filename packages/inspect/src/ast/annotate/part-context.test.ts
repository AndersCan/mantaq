import { expect, test } from "vite-plus/test";
import { analyzeModule } from "./annotate.ts";
import { Either } from "@mantaq/utils";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { join } from "node:path";

const file = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/part-context.ts");

test("a returned actor's context fields land in partContext by its name; `actor`, context-less actors and non-actors do not", () => {
  const machines = Either.getRight(analyzeModule({ file, root: EXAMPLE_ROOT }))?.machines;
  const shop = machines?.find((found) => found.id === "shop");
  expect({
    root: shop?.context?.map((field) => field.name),
    parts: Object.fromEntries(
      Object.entries(shop?.partContext ?? {}).map(([name, fields]) => [
        name,
        fields.map((field) => field.name),
      ]),
    ),
  }).toEqual({ root: ["page"], parts: { cart: ["items"] } });
});

test("inspectModule carries partContext into the viz machine", async () => {
  const { inspectModule } = await import("../../index.ts");
  const { shop } = await import("../../fixtures/part-context.ts");
  const inspected = await inspectModule(file, {
    load: () => Promise.resolve({ shop }),
    fuzz: false,
  });
  const machine = inspected.machines.find((found) => found.id === "shop");
  expect(Object.keys(machine?.partContext ?? {})).toEqual(["cart"]);
});
