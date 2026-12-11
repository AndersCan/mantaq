import { describe, expect, test } from "vite-plus/test";
import { groupedRefused } from "../../fixtures/grouped-refused.ts";
import { inspect } from "../../inspect/inspect.ts";
import { join } from "node:path";

const FIXTURES = join(import.meta.dirname, "..", "..", "fixtures");
const FILE = join(FIXTURES, "grouped-refused.ts");

describe("a refused @group tag", () => {
  test("inspect() warns with the state, the group and the rule, once", () => {
    const { warnings } = inspect({
      machine: groupedRefused,
      source: { file: FILE, root: FIXTURES },
    });
    const refused = warnings.filter((warning) => warning.includes("@group"));
    expect(refused).toEqual([
      'state waiting: @group "pay.ment" not drawn: group name "pay.ment" contains "."',
    ]);
  });
});
