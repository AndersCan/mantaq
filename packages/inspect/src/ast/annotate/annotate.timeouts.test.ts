import * as dottedState from "../../fixtures/dotted-state-timeouts.ts";
import { describe, expect, test } from "vite-plus/test";
import { EXAMPLE_ROOT } from "../../inspect/examples.ts";
import { inspectModule } from "../../inspect/inspect.ts";
import { join } from "node:path";

const FIXTURE = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/dotted-state-timeouts.ts");

describe("effect timeouts keyed by state name", () => {
  test("an effect in a state whose name contains a dot keeps its withTimeout length", async () => {
    const inspected = await inspectModule(FIXTURE, {
      load: () => Promise.resolve(dottedState),
      fuzz: false,
    });
    const machine = inspected.machines.find((found) => found.id === "dotted-deadline");
    const effectIn = (id: string) => machine?.states.find((state) => state.id === id)?.effects[0];
    expect(effectIn("waiting")).toEqual(
      expect.objectContaining({ name: "deadline", timeouts: [{ event: "expired", ms: 800 }] }),
    );
    expect(effectIn("wait.ing")).toEqual(
      expect.objectContaining({ name: "deadline", timeouts: [{ event: "expired", ms: 800 }] }),
    );
  });
});
