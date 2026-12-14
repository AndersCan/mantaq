import { defineConfig } from "vite-plus";
import { fileURLToPath } from "node:url";

// oxlint-disable-next-line oxlinter/named-exports-only -- framework-mandated default export for vite config
export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      vite: "src/vite/vite.ts",
      astro: "src/astro/astro.ts",
      "astro-client": "src/astro/client.ts",
      record: "src/record/record.ts",
      drive: "src/drive/drive.ts",
      "live-entry": "src/live-page/live-entry.ts",
      "preview-entry": "src/live-page/preview-entry.ts",
      "check-site-cli": "src/site-check/check-site-cli.ts",
      "viz-cli": "src/viz-cli/viz-cli.ts",
    },
    dts: {
      generator: "tsgo",
    },
    exports: {
      devExports: true,
      exclude: ["check-site-cli", "viz-cli"],
      bin: {
        "mantaq-check-site": "./src/site-check/check-site-cli.ts",
        "mantaq-viz": "./src/viz-cli/viz-cli.ts",
      },
      // Shipped as source: Astro compiles it in the user's site.
      customExports: (exports) => ({
        ...exports,
        "./astro/Machine.astro": "./src/astro/Machine.astro",
        "./astro/Machines.astro": "./src/astro/Machines.astro",
      }),
    },
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {},
  test: {
    globalSetup: [fileURLToPath(new URL("../../scripts/test-home.setup.mjs", import.meta.url))],
    testTimeout: 30_000,
    alias: {
      "virtual:mantaq/targets": new URL("src/astro/virtual-targets.stub.ts", import.meta.url)
        .pathname,
    },
  },
});
