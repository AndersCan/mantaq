import { defineConfig } from "vite-plus";
import { fileURLToPath } from "node:url";

// oxlint-disable-next-line oxlinter/named-exports-only -- framework-mandated default export for vite config
export default defineConfig({
  pack: [
    {
      entry: {
        index: "src/index.ts",
        internal: "src/internal.ts",
        viewer: "src/viewer/embed.ts",
        page: "src/viewer/page.ts",
        watch: "src/viewer/watch/mount-watch.ts",
      },
      dts: {
        generator: "tsgo",
      },
      exports: false,
    },
    // `page.js`: one browser file any server can send, every dependency inside it and no CSS.
    {
      entry: { page: "src/page/page-main.ts" },
      platform: "browser",
      deps: { alwaysBundle: [/.*/] },
      outExtensions: () => ({ js: ".js" }),
      minify: true,
      dts: false,
      clean: false,
      exports: false,
    },
  ],
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  test: {
    globalSetup: [fileURLToPath(new URL("../../scripts/test-home.setup.ts", import.meta.url))],
  },
  fmt: {},
});
