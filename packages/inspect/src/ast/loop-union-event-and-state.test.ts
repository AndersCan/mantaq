import { describe, expect, test } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { join } from "node:path";
import { loadSource } from "./program.ts";

describe("a loop over a union of events and a state name union with a non-literal member", () => {
  test("its one registration has neither an event nor a state name", () => {
    const registrations = Either.getRight(
      loadSource({
        file: join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/loop-union-event-and-state.ts"),
        root: EXAMPLE_ROOT,
      }),
    )?.registrations;
    expect(registrations).toHaveLength(1);
    expect(registrations?.[0]?.event).toBeNull();
    expect(registrations?.[0]?.state).toBeNull();
  });
});
