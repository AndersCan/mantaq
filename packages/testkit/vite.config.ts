import { defineConfig } from "vite-plus";
import { fileURLToPath } from "node:url";

// oxlint-disable-next-line oxlinter/named-exports-only -- framework-mandated default export for vite config
export default defineConfig({
  pack: {
    dts: {
      generator: "tsgo",
    },
    exports: { devExports: true },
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
        statements: 82,
        branches: 90,
        functions: 74,
        lines: 82,
      },
    },
  },
  fmt: {},
});
