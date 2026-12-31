import { expect, test } from "vite-plus/test";
import { parsePackageName } from "./parse-package-name.ts";

test("reads the name of a package.json text, and gives nothing for a text without one", () => {
  expect(parsePackageName('{"name":"@mantaq/core","version":"1.0.0"}')).toBe("@mantaq/core");
  expect(parsePackageName('{"name":3}')).toBeUndefined();
  expect(parsePackageName("[]")).toBeUndefined();
  expect(parsePackageName("null")).toBeUndefined();
});

test("a text that is not valid JSON gives no name, it does not throw", () => {
  expect(parsePackageName("{")).toBeUndefined();
  expect(parsePackageName('{"name":"app",}')).toBeUndefined();
});
