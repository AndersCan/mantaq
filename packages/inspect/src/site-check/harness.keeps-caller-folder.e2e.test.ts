import { expect, test } from "vite-plus/test";
import { Either } from "@mantaq/utils";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openViz } from "./harness.ts";

test("a folder returned by makeTempDir is kept when opening fails", async () => {
  const victim = mkdtempSync(join(tmpdir(), "caller-folder-"));
  const keep = join(victim, "keep.txt");
  writeFileSync(keep, "caller data");
  try {
    const opened = await openViz({
      file: join(victim, "missing.ts"),
      makeTempDir: () => victim,
    });
    expect(Either.isLeft(opened)).toBe(true);
    expect(existsSync(keep)).toBe(true);
  } finally {
    rmSync(victim, { recursive: true, force: true });
  }
});
