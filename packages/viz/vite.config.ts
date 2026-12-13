import { defineConfig } from "vite-plus";
import { fileURLToPath } from "node:url";

// oxlint-disable-next-line oxlinter/named-exports-only -- framework-mandated default export for vite config
export default defineConfig({
  pack: {
    entry: {
      index: "src/index.ts",
      viewer: "src/viewer/embed.ts",
      page: "src/viewer/page.ts",
      watch: "src/viewer/watch/mount-watch.ts",
    },
    dts: {
      generator: "tsgo",
    },
    exports: false,
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  test: {
    globalSetup: [fileURLToPath(new URL("../../scripts/test-home.setup.mjs", import.meta.url))],
  },
  fmt: {},
});
