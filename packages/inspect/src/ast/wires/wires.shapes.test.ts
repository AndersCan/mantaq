import { depot, mailer, orders, stock } from "../../fixtures/wired-shapes/machines.ts";
import { beforeAll, describe, expect, test } from "vite-plus/test";
import { inspectModule } from "../../inspect/inspect.ts";
import { join } from "node:path";
import { scanAppCode } from "./wires.ts";
import ts from "typescript";

const ROOT = join(import.meta.dirname, "..", "..", "fixtures");
const DIR = join(ROOT, "wired-shapes");
const MACHINES = join(DIR, "machines.ts");

let scanned: ReturnType<typeof scanAppCode>;

beforeAll(async () => {
  const load = async () => ({ depot, mailer, orders, stock });
  const { machines } = await inspectModule(MACHINES, { load, fuzz: false });
  scanned = scanAppCode({ root: ROOT, files: [MACHINES], machines });
}, 60_000);

/** Triggers of the wires from the app.ts line that ends in the comment `tag`. */
function triggersAt(tag: string): string[] {
  const lines = ts.sys.readFile(join(DIR, "app.ts"))?.split("\n") ?? [];
  const at = `wired-shapes/app.ts:${lines.findIndex((line) => line.endsWith(`// ${tag}`)) + 1}`;
  const found = scanned.wires.filter((wire) => wire.at === at);
  return found.map((wire) => wire.trigger).sort();
}

describe("scanAppCode reads the shapes app code is written in", () => {
  test("a machine used through a barrel that renames it is run", () => {
    expect(scanned.notRun).toEqual([]);
  });

  test.each([
    { tag: "method", triggers: ["output"] },
    { tag: "shorthand", triggers: ["output"] },
    { tag: "either", triggers: ["paid", "shipped"] },
    { tag: "either or late", triggers: ["output"] },
    { tag: "both", triggers: ["refused"] },
    { tag: "negated", triggers: ["output"] },
  ])("a send after the $tag guard or listener comes from $triggers", ({ tag, triggers }) => {
    expect(triggersAt(tag)).toEqual(triggers);
  });

  test("a listener whose only check is negated or returns early hears every output", () => {
    expect(scanned.unheard).toEqual([]);
  });
});
