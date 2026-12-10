import { expect, test } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { join } from "node:path";
import { openViz } from "./harness.ts";
import { tmpdir } from "node:os";

const checkout = join(import.meta.dirname, "../../../../apps/docs/src/content/docs/checkout.ts");

test("names the temp folder when it does not exist, instead of rejecting", async () => {
  const missing = join(tmpdir(), "mantaq-no-such-folder-for-test", "missing");
  const opened = await openViz({ file: checkout, tempRoot: missing });
  expect(Either.getLeft(opened)).toBe(
    `could not make a temp folder in ${missing}: ENOENT: no such file or directory, mkdtemp '${join(missing, "mantaq-harness-XXXXXX")}'`,
  );
});
