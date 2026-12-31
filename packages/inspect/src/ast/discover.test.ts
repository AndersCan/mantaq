import { describe, expect, test } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { join } from "node:path";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { machineExports } from "./discover.ts";
import { loadSource } from "./program.ts";

const FIXTURE = join(
  EXAMPLE_ROOT,
  "packages/inspect/src/fixtures/app/packages/core/user-machine.ts",
);

describe("machineExports: core's Machine is read by its package", () => {
  test("with no package.json anywhere above the file, a never create is not core's", () => {
    const loaded = Either.getRight(loadSource({ file: FIXTURE, root: EXAMPLE_ROOT }));
    if (loaded === undefined) throw new Error("fixture did not load");
    expect(machineExports(loaded, { readManifest: () => undefined })).toEqual([]);
  });
});
