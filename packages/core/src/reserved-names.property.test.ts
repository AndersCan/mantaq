import { Actor, state } from "./index.ts";
import { Either } from "@mantaq/utils";
import { anyName, fc, runProperty } from "@mantaq/pbt";
import { test } from "vite-plus/test";

const RESERVED = ["Any", "__error"];

test("a state can have every name but the reserved ones, at any place in the list", () => {
  runProperty(
    fc.tuple(fc.oneof(anyName, fc.constantFrom(...RESERVED)), fc.boolean()),
    ([name, isFirst]) => {
      const start = state("start state")();
      const other = state(name)();
      const built = Either.from(() =>
        Actor({
          inputs: [],
          states: isFirst ? [other, start] : [start, other],
          initial: start,
          setup: () => {},
        }),
      );
      const [failure] = built;
      const message = failure instanceof Error ? failure.message : undefined;
      const expected = RESERVED.includes(name)
        ? `[Actor] state name "${name}" is reserved`
        : undefined;
      return message === expected;
    },
  );
});
