import { defineConfig } from "vite-plus";
import { fileURLToPath } from "node:url";

// oxlint-disable-next-line oxlinter/named-exports-only -- framework-mandated default export for vite config
export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
    },
    dts: {
      generator: "tsgo",
    },
    exports: { devExports: true },
    minify: true,
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  test: {
    globalSetup: [fileURLToPath(new URL("../../scripts/test-home.setup.mjs", import.meta.url))],
    coverage: {
      reporter: ["text", "text-summary"],
      thresholds: {
        statements: 85,
        branches: 82,
        functions: 75,
        lines: 88,
      },
    },
  },
  fmt: {},
});
