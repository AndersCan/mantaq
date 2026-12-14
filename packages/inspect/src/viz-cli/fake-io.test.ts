import { describe, expect, test } from "vite-plus/test";
import { fakeIo } from "./fake-io.ts";

describe("fakeIo", () => {
  test("records checks, loads, writes, log lines and exit codes in order", async () => {
    const fake = fakeIo({
      cwd: "/app",
      load: (file) => Promise.resolve({ file }),
      exists: (file) => file === "/app/a.ts",
    });
    const found = [fake.io.exists("/app/a.ts"), fake.io.exists("/app/b.ts")];
    const loaded = await fake.io.load("/app/a.ts");
    fake.io.write("{}");
    fake.io.log("first");
    fake.io.log("second");
    fake.io.exit(1);
    fake.io.exit(0);
    expect({
      found,
      checked: fake.checked(),
      loaded,
      files: fake.loaded(),
      written: fake.written(),
      logged: fake.logged(),
      exits: fake.exits(),
    }).toEqual({
      found: [true, false],
      checked: ["/app/a.ts", "/app/b.ts"],
      loaded: { file: "/app/a.ts" },
      files: ["/app/a.ts"],
      written: ["{}"],
      logged: ["first", "second"],
      exits: [1, 0],
    });
  });

  test("resolves a relative argument against cwd and keeps an absolute one", () => {
    const { io } = fakeIo({ cwd: "/app/src", load: () => Promise.resolve({}), exists: () => true });
    expect([io.resolve("prs.ts"), io.resolve("../lib/a.ts"), io.resolve("/other/b.ts")]).toEqual([
      "/app/src/prs.ts",
      "/app/lib/a.ts",
      "/other/b.ts",
    ]);
  });
});
