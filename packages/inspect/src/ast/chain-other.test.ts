import { describe, expect, test } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { join } from "node:path";
import { loadSource } from "./program.ts";

const FIXTURE = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/chain-other.ts");

describe("links on a root that is neither m.state(s) nor m.any()", () => {
  test("tools.make().on(...) and tools.make().effect(...) register nothing", () => {
    const read = Either.getRight(loadSource({ file: FIXTURE, root: EXAMPLE_ROOT }));
    expect({
      registrations: read?.registrations.map((each) => `${each.kind} ${each.state} ${each.event}`),
      timeouts: [...(read?.effectTimeouts.keys() ?? [])],
    }).toEqual({ registrations: ["on a GO"], timeouts: [] });
  });
});
