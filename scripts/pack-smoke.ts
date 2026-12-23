#!/usr/bin/env node
/**
 * Pack smoke test: install the packed tarball of every published package into a
 * directory outside the workspace, next to a real `vite`, and check what a user
 * would run: each package imports and carries its types, every @mantaq/viz
 * export resolves, and the mantaqViz plugin page carries a stylesheet.
 *
 * Run it after `vp run ready` (not inside `vp run`: the task runner breaks the
 * nested `vp pack` that `prepack` starts).
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

interface PublishedPackage {
  name: string;
  dir: string;
}

const PACKAGES: PublishedPackage[] = readdirSync(join(ROOT, "packages")).flatMap((entry) => {
  const dir = join(ROOT, "packages", entry);
  const file = join(dir, "package.json");
  if (!existsSync(file)) return [];
  const { name, private: isPrivate } = JSON.parse(readFileSync(file, "utf8"));
  return isPrivate === true ? [] : [{ name, dir }];
});

interface RunOptions {
  args: string[];
  cwd: string;
}

function run(command: string, options: RunOptions): string {
  const { args, cwd } = options;
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

function fail(message: string) {
  console.error(`pack-smoke: FAIL ${message}`);
  process.exitCode = 1;
}

interface CheckOptions {
  message: string;
}

function check(condition: boolean, options: CheckOptions) {
  const { message } = options;
  if (condition) console.log(`pack-smoke: ok   ${message}`);
  else fail(message);
}

/** Packs each package; returns its tarball path by name. */
function packAll(tarballs: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const { name, dir } of PACKAGES) {
    const out = run("vp", {
      args: ["pm", "pack", "--pack-destination", tarballs],
      cwd: dir,
    });
    const file = out
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".tgz"))
      .pop();
    if (file === undefined) throw new Error(`no tarball packed for ${name}`);
    files[name] = file;
  }
  return files;
}

interface InstallAppOptions {
  /** Each package's tarball path, by name. */
  files: Record<string, string>;
}

/**
 * Installs the tarballs into `app`, next to a real vite and astro.
 */
function installApp(app: string, options: InstallAppOptions) {
  const { files } = options;
  const tarballs = Object.fromEntries(
    Object.entries(files).map(([name, file]) => [name, `file:${file}`]),
  );
  writeFileSync(
    join(app, "package.json"),
    JSON.stringify({
      name: "pack-smoke",
      private: true,
      type: "module",
      dependencies: {
        ...tarballs,
        astro: "^7.2.0",
        vite: "latest",
      },
      overrides: tarballs,
    }),
  );
  run("npm", { args: ["install", "--no-audit", "--no-fund"], cwd: app });
  copyFileSync(join(ROOT, "packages/inspect/src/fixtures/retry.ts"), join(app, "retry.ts"));
}

/** Every package loads in Node, and its main entry has type declarations beside it. */
function checkImports(app: string) {
  for (const { name } of PACKAGES) {
    const script = `const m = await import(${JSON.stringify(name)}); console.log(Object.keys(m).length); process.exit()`;
    const ran = spawnSync("node", ["--input-type=module", "-e", script], {
      cwd: app,
      encoding: "utf8",
    });
    check(ran.status === 0 && Number(ran.stdout) > 0, {
      message: `${name} imports and has exports ${ran.stderr.trim()}`.trimEnd(),
    });
    const types = join(app, "node_modules", name, "dist/index.d.mts");
    check(existsSync(types), { message: `${name} has type declarations` });
  }
}

interface InstalledPackage {
  bin?: Record<string, string>;
  exports: Record<string, unknown>;
}

function checkBins(app: string) {
  const installed: InstalledPackage = JSON.parse(
    readFileSync(join(app, "node_modules/@mantaq/inspect/package.json"), "utf8"),
  );
  check(installed.bin?.["mantaq-check-site"] !== undefined, {
    message: "inspect tarball has the mantaq-check-site bin",
  });
  const usage = spawnSync(join(app, "node_modules/.bin/mantaq-check-site"), [], {
    encoding: "utf8",
  });
  check(usage.status === 2 && usage.stderr.includes("usage: mantaq-check-site <dir>"), {
    message:
      "mantaq-check-site with no arguments exits 2 with the usage line (needs no playwright)",
  });
  check(!("./live-embedded" in installed.exports), {
    message: "inspect tarball has no live-embedded export",
  });
  checkVizCli(app);
}

/** `mantaq-viz` from the tarball writes a document for a machine file, with no Vite involved. */
function checkVizCli(app: string) {
  const bin = join(app, "node_modules/.bin/mantaq-viz");
  const usage = spawnSync(bin, [], { cwd: app, encoding: "utf8" });
  check(usage.status === 2 && usage.stderr === "usage: mantaq-viz <files...>\n", {
    message: "mantaq-viz with no arguments exits 2 with the usage line",
  });
  const ran = spawnSync(bin, ["retry.ts"], { cwd: app, encoding: "utf8" });
  const machines: { id: string }[] = ran.status === 0 ? JSON.parse(ran.stdout).machines : [];
  check(machines.length === 1 && machines[0].id === "retry", {
    message: "mantaq-viz retry.ts writes a document with the retry machine",
  });
}

interface PluginReport {
  results: Record<string, boolean>;
  page: string;
  entryStatus: number;
  schemaVersion: number;
  pageJsCheck: { imports: boolean; htmlBreaking: boolean; scriptEnds: number };
}

function checkPlugin(app: string) {
  writeFileSync(
    join(app, "check.mjs"),
    `
import { createServer } from "vite";
import { mantaqViz } from "@mantaq/inspect/vite";
import { pageHtml } from "@mantaq/viz";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const results = {};
for (const id of ["@mantaq/viz", "@mantaq/viz/viewer", "@mantaq/viz/page", "@mantaq/viz/page.js", "@mantaq/viz/watch", "@mantaq/viz/viewer.css", "@mantaq/viz/page.css", "@mantaq/inspect"]) {
results[id] = existsSync(fileURLToPath(import.meta.resolve(id)));
}
await import("@mantaq/viz/page");
await import("@mantaq/viz/viewer");
await import("@mantaq/inspect");
const server = await createServer({
root: process.cwd(),
configFile: false,
logLevel: "silent",
server: { port: 0, host: "127.0.0.1" },
plugins: [mantaqViz({ machines: ["retry.ts"], fuzz: { iterations: 50 } })],
});
await server.listen();
const origin = "http://127.0.0.1:" + server.httpServer.address().port;
const page = await (await fetch(origin + "/__mantaq/")).text();
const entry = page.match(/src="(\\/@fs[^"]+)"/)?.[1];
const entryStatus = (await fetch(origin + entry)).status;
const doc = await (await fetch(origin + "/__mantaq/viz.json")).json();
await server.close();
const pageJs = readFileSync(fileURLToPath(import.meta.resolve("@mantaq/viz/page.js")), "utf8");
const standalone = pageHtml({ source: { watch: "/watch" }, script: { text: pageJs }, css: { text: "" } });
const pageJsCheck = {
imports: /\\bimport\\s*[("'{*]|\\bimport\\s+[\\w$]/.test(pageJs),
htmlBreaking: /<\\/script|<script|<!--/i.test(pageJs),
scriptEnds: standalone.match(/<\\/script/gi)?.length ?? 0,
};
console.log(JSON.stringify({ results, page, entryStatus, schemaVersion: doc.schemaVersion, pageJsCheck }));
`,
  );
  const out: PluginReport = JSON.parse(
    run("node", { args: ["check.mjs"], cwd: app })
      .trim()
      .split("\n")
      .pop() ?? "",
  );
  for (const [id, found] of Object.entries(out.results)) {
    check(found, { message: `${id} resolves to a file` });
  }
  check(out.page.includes("<style>") && out.page.includes("viz-main"), {
    message: "plugin page carries a stylesheet",
  });
  check(out.entryStatus === 200, { message: "plugin page serves the live entry" });
  check(out.schemaVersion === 20, { message: "plugin serves a v20 document" });
  check(!out.pageJsCheck.imports, {
    message: "page.js imports nothing: every dependency is bundled",
  });
  check(!out.pageJsCheck.htmlBreaking, { message: "page.js holds no </script, <script or <!--" });
  check(out.pageJsCheck.scriptEnds === 1, {
    message: "pageHtml inlines page.js in one script element",
  });
}

function checkAstro(app: string) {
  const site = join(app, "site");
  mkdirSync(join(site, "src", "pages"), { recursive: true });
  copyFileSync(join(app, "retry.ts"), join(site, "retry.ts"));
  writeFileSync(
    join(site, "astro.config.mjs"),
    `import { defineConfig } from "astro/config";
import { mantaqViz } from "@mantaq/inspect/astro";
export default defineConfig({ integrations: [mantaqViz({ machines: ["retry.ts"], fuzz: false })] });
`,
  );
  writeFileSync(
    join(site, "src/pages/index.astro"),
    `---
import Machine from "@mantaq/inspect/astro/Machine.astro";
---
<html><body><Machine src="retry.ts" /></body></html>
`,
  );
  writeFileSync(
    join(site, "src/pages/machines.astro"),
    `---
import Machines from "@mantaq/inspect/astro/Machines.astro";
---
<html><body><Machines pages={{ "": ["retry.ts"] }} /></body></html>
`,
  );
  run(join(app, "node_modules/.bin/astro"), { args: ["build", "--root", site], cwd: app });
  const html = readFileSync(join(site, "dist/index.html"), "utf8");
  check(html.includes("mantaq-machine"), { message: "astro build renders a Machine" });
  check(readFileSync(join(site, "dist/machines/index.html"), "utf8").includes("mantaq-machines"), {
    message: "astro build renders Machines",
  });
  check(
    readdirSync(join(site, "dist/_astro")).some((file) => file.endsWith(".js")),
    { message: "astro build emits the viewer script" },
  );
}

function main() {
  const work = mkdtempSync(join(tmpdir(), "mantaq-pack-smoke-"));
  const tarballs = join(work, "tarballs");
  const app = join(work, "app");
  mkdirSync(tarballs);
  mkdirSync(app);
  try {
    const files = packAll(tarballs);
    installApp(app, { files });
    checkImports(app);
    checkBins(app);
    checkPlugin(app);
    checkAstro(app);
  } catch (error) {
    fail(String(error));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main();
