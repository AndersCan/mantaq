import { expect, test } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { join } from "node:path";
import { openViz } from "./harness.ts";

const checkout = join(import.meta.dirname, "../../../../apps/docs/src/content/docs/checkout.ts");

test("names the temp folder when it does not exist, instead of rejecting", async () => {
  const missing = "/no-such-folder/missing";
  const opened = await openViz({
    file: checkout,
    tempRoot: missing,
    makeTempDir: (prefix) => {
      throw new Error(`ENOENT: no such file or directory, mkdtemp '${prefix}XXXXXX'`);
    },
  });
  expect(Either.getLeft(opened)).toBe(
    `could not make a temp folder in ${missing}: ENOENT: no such file or directory, mkdtemp '${join(missing, "mantaq-harness-XXXXXX")}'`,
  );
});
