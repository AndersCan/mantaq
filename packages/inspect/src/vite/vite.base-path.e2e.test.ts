import { mantaqViz } from "./vite.ts";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { describe, expect, test } from "vite-plus/test";

describe("mantaqViz build under a sub-path base", () => {
  test("the page's script, read from the page's own folder, is a file the build emitted", async () => {
    const out = mkdtempSync(join(import.meta.dirname, "sub-site-"));
    try {
      await build({
        root: join(import.meta.dirname, "..", "fixtures"),
        configFile: false,
        logLevel: "silent",
        build: { outDir: out, emptyOutDir: true, minify: false },
        plugins: [mantaqViz({ machines: ["retry.ts"], base: "/docs/", fuzz: false })],
      });
      const html = readFileSync(join(out, "docs", "index.html"), "utf8");
      const src = html.match(/<script type="module" src="([^"]+)"/)?.[1] ?? "";
      expect(src).not.toBe("");
      expect(existsSync(join(out, "docs", src))).toBe(true);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 60_000);
});
