import { expect, test } from "vite-plus/test";
import { event } from "./event.ts";

const back = event("back")();

test("is() accepts a value from create() and rejects a plain object with the same shape", () => {
  const made: unknown = back.create();
  expect(back.is(made)).toBe(true);
  expect(back.is({ type: "back" })).toBe(false);
});
