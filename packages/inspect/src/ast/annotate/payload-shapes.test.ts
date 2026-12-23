import { Either } from "@mantaq/utils";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { analyzeModule } from "./annotate.ts";

const file = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/payload-shapes.ts");
const analyzed = Either.getRight(analyzeModule({ file, root: EXAMPLE_ROOT }));
const found = analyzed?.machines[0];

const inputs = (event: string) =>
  found?.fields[event]?.map(({ name, input, choices, optional }) => ({
    name,
    input,
    choices,
    optional,
  }));

test("a branded value is asked for and sampled as the value it brands", () => {
  expect(found?.samples["PAY"]).toEqual([
    { user: "sample", amount: 1, method: "sample" },
    { user: "sample", amount: 1, method: "card" },
  ]);
  expect(inputs("PAY")).toEqual([
    { name: "user", input: "text", choices: [], optional: false },
    { name: "amount", input: "number", choices: [], optional: false },
    { name: "method", input: "text", choices: [], optional: false },
  ]);
});

test("a payload with several shapes lists the fields of each, optional unless every shape has them", () => {
  expect(inputs("NOTIFY")).toEqual([
    { name: "via", input: "choice", choices: ["mail", "sms"], optional: false },
    { name: "address", input: "text", choices: [], optional: true },
    { name: "retry", input: "choice", choices: [false, true], optional: false },
    { name: "phone", input: "number", choices: [], optional: true },
  ]);
});

test("a payload with several shapes has samples of each", () => {
  expect(found?.samples["NOTIFY"]).toEqual([
    { via: "mail", address: "sample", retry: false },
    { via: "mail", address: "sample", retry: true },
    { via: "sms", phone: 1, retry: false },
    { via: "sms", phone: 1, retry: true },
  ]);
});

test("a field the shapes type differently is asked for as JSON", () => {
  const score = found?.fields["RATE"]?.find((field) => field.name === "score");
  expect(score).toMatchObject({ type: "number | string", input: "json", choices: [], sample: 1 });
});

test("a payload that is itself a branded value has a sample and no fields", () => {
  expect(found?.samples["GREET"]).toEqual(["sample"]);
  expect(inputs("GREET")).toBeUndefined();
});

test("an event two actors of a machine take with different payloads has the samples and fields of both", () => {
  expect(found?.samples["PING"]).toEqual([{ count: 1 }, { name: "sample" }]);
  expect(inputs("PING")).toEqual([
    { name: "count", input: "number", choices: [], optional: true },
    { name: "name", input: "text", choices: [], optional: true },
  ]);
});
