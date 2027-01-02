import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { machine, run } from "./fixture.ts";

const CLI = join(import.meta.dirname, "cli.ts");
const PACKAGE = join(import.meta.dirname, "..");
const roots: string[] = [];

interface RunCliOptions {
  cwd: string;
}

interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs the CLI with plain Node, as a user's shell would. Temp paths read as `<root>`. */
function runCli(args: string[], options: RunCliOptions): Outcome {
  const ran = spawnSync(process.execPath, [CLI, ...args], { cwd: options.cwd, encoding: "utf8" });
  return {
    code: ran.status ?? -1,
    stdout: hideRoot(ran.stdout, options),
    stderr: hideRoot(ran.stderr, options),
  };
}

function hideRoot(text: string, options: RunCliOptions): string {
  return text.replaceAll(options.cwd, "<root>");
}

/**
 * A project folder with `@mantaq/core` resolvable from it, a `tsconfig.json`
 * (an object is written as JSON, a string as is) and the given source files.
 */
function project(config: object | string, sources: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "mantaq-codemod-"));
  roots.push(root);
  symlinkSync(join(PACKAGE, "node_modules"), join(root, "node_modules"), "dir");
  writeFileSync(
    join(root, "tsconfig.json"),
    typeof config === "string" ? config : JSON.stringify(config),
  );
  for (const [name, text] of Object.entries(sources)) {
    mkdirSync(join(root, name, ".."), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

/** The compiler options of `fixture.ts`, as a tsconfig. */
const COMPILER_OPTIONS = {
  module: "NodeNext",
  moduleResolution: "NodeNext",
  target: "ESNext",
  strict: true,
  noEmit: true,
  allowImportingTsExtensions: true,
  skipLibCheck: true,
  lib: ["ESNext"],
  types: [],
};

const CONFIG = { compilerOptions: COMPILER_OPTIONS, include: ["src"] };
const SOURCE = "src/machine.ts";
/** A source that the event-key transform changes. */
const TEXT = machine(`    m.on(idle, { eventRef: go, handler: () => ({}) });`);

interface ReadOptions {
  root: string;
  name: string;
}

function read(options: ReadOptions): string {
  return readFileSync(join(options.root, options.name), "utf8");
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const USAGE = "Usage: mantaq-codemod <tsconfig.json>... [--dry-run]\n";

describe("mantaq-codemod CLI", () => {
  test("a missing config fails", () => {
    const root = project(CONFIG, { [SOURCE]: TEXT });
    const ran = runCli(["missing/tsconfig.json"], { cwd: root });
    expect(ran).toEqual({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("missing/tsconfig.json: error"),
    });
  });

  test("a config with broken JSON fails and writes nothing", () => {
    const root = project('{ "include": ["src"], ', { [SOURCE]: TEXT });
    const ran = runCli(["tsconfig.json"], { cwd: root });
    expect(ran).toEqual({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("tsconfig.json: "),
    });
    expect(read({ root, name: SOURCE })).toBe(TEXT);
  });

  test("a bad config leaves the good project's file untouched", () => {
    const root = project(CONFIG, { [SOURCE]: TEXT });
    const bad = project({ extends: "./missing.json", include: ["src"] }, { [SOURCE]: TEXT });
    const ran = runCli(["tsconfig.json", join(bad, "tsconfig.json")], { cwd: root });
    expect(ran).toEqual({ code: 1, stdout: "", stderr: expect.stringContaining("missing.json") });
    expect(read({ root, name: SOURCE })).toBe(TEXT);
  });

  test("a config that matches no source file fails", () => {
    const root = project(CONFIG);
    const ran = runCli(["tsconfig.json"], { cwd: root });
    expect(ran).toEqual({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("No inputs were found"),
    });
  });

  test("a config with only references fails", () => {
    const root = project({ files: [], references: [{ path: "./app" }] });
    expect(runCli(["tsconfig.json"], { cwd: root })).toEqual({
      code: 1,
      stdout: "",
      stderr: "tsconfig.json: no source files\n",
    });
  });

  test("a config that finds only node_modules files fails and writes nothing", () => {
    const root = project(
      { files: ["packages/dep/node_modules/lib/index.ts"] },
      { "packages/dep/node_modules/lib/index.ts": TEXT },
    );
    const ran = runCli(["tsconfig.json"], { cwd: root });
    expect(ran).toEqual({
      code: 1,
      stdout: "",
      stderr: "tsconfig.json: no source files (node_modules is skipped)\n",
    });
    expect(read({ root, name: "packages/dep/node_modules/lib/index.ts" })).toBe(TEXT);
  });

  test("a project that lives under node_modules migrates its own sources", () => {
    const root = mkdtempSync(join(tmpdir(), "mantaq-codemod-"));
    roots.push(root);
    const app = join(root, "node_modules", "app");
    mkdirSync(join(app, "src"), { recursive: true });
    symlinkSync(join(PACKAGE, "node_modules"), join(app, "node_modules"), "dir");
    writeFileSync(join(app, "tsconfig.json"), JSON.stringify(CONFIG));
    writeFileSync(join(app, SOURCE), TEXT);
    const ran = runCli(["node_modules/app/tsconfig.json"], { cwd: root });
    expect(ran.code).toBe(0);
    expect(read({ root: app, name: SOURCE })).not.toBe(TEXT);
  });

  test("a project whose own folder is named node_modules migrates its sources, not what is installed in it", () => {
    const root = mkdtempSync(join(tmpdir(), "mantaq-codemod-"));
    roots.push(root);
    const app = join(root, "node_modules");
    const installed = "packages/dep/node_modules/lib/index.ts";
    mkdirSync(join(app, "src"), { recursive: true });
    mkdirSync(join(app, "packages/dep/node_modules/lib"), { recursive: true });
    symlinkSync(join(PACKAGE, "node_modules/@mantaq"), join(app, "@mantaq"), "dir");
    writeFileSync(join(app, "tsconfig.json"), JSON.stringify({ ...CONFIG, files: [installed] }));
    writeFileSync(join(app, SOURCE), TEXT);
    writeFileSync(join(app, installed), TEXT);
    const ran = runCli(["tsconfig.json"], { cwd: app });
    expect(ran.code).toBe(0);
    expect(read({ root: app, name: SOURCE })).not.toBe(TEXT);
    expect(read({ root: app, name: installed })).toBe(TEXT);
  });

  test("a project whose own folder is named node_modules leaves the packages installed at its top level alone", () => {
    const root = mkdtempSync(join(tmpdir(), "mantaq-codemod-"));
    roots.push(root);
    const app = join(root, "node_modules");
    mkdirSync(join(app, "src"), { recursive: true });
    mkdirSync(join(app, "dep"), { recursive: true });
    mkdirSync(join(app, "@s", "p"), { recursive: true });
    symlinkSync(join(PACKAGE, "node_modules/@mantaq"), join(app, "@mantaq"), "dir");
    writeFileSync(join(app, "tsconfig.json"), JSON.stringify({ ...CONFIG, include: ["**/*"] }));
    writeFileSync(join(app, SOURCE), TEXT);
    writeFileSync(join(app, "src", "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(join(app, "src", "index.ts"), TEXT);
    for (const dir of ["dep", "@s/p"]) {
      writeFileSync(join(app, dir, "package.json"), JSON.stringify({ name: dir }));
      writeFileSync(join(app, dir, "index.ts"), TEXT);
    }
    const ran = runCli(["tsconfig.json"], { cwd: app });
    expect(ran.code).toBe(0);
    expect(read({ root: app, name: SOURCE })).not.toBe(TEXT);
    expect(read({ root: app, name: "src/index.ts" })).not.toBe(TEXT);
    expect(read({ root: app, name: "dep/index.ts" })).toBe(TEXT);
    expect(read({ root: app, name: "@s/p/index.ts" })).toBe(TEXT);
  });

  test("a project under node_modules leaves the package beside it alone", () => {
    const root = mkdtempSync(join(tmpdir(), "mantaq-codemod-"));
    roots.push(root);
    const app = join(root, "node_modules", "app");
    const lib = join(root, "node_modules", "lib");
    for (const dir of [app, lib]) {
      mkdirSync(join(dir, "src"), { recursive: true });
      symlinkSync(join(PACKAGE, "node_modules"), join(dir, "node_modules"), "dir");
      writeFileSync(join(dir, SOURCE), TEXT);
    }
    // The config sits in a folder of its package, so the package's own sources are reached with `..` too.
    mkdirSync(join(app, "config"));
    const config = { ...CONFIG, include: ["../src", "../../lib/src"] };
    writeFileSync(join(app, "config", "tsconfig.json"), JSON.stringify(config));
    const ran = runCli(["node_modules/app/config/tsconfig.json"], { cwd: root });
    expect(ran.code).toBe(0);
    expect(read({ root: app, name: SOURCE })).not.toBe(TEXT);
    expect(read({ root: lib, name: SOURCE })).toBe(TEXT);
  });

  test("an ordinary project leaves a sibling package without package.json under node_modules alone", () => {
    const root = mkdtempSync(join(tmpdir(), "mantaq-codemod-"));
    roots.push(root);
    const dep = join(root, "node_modules", "dep");
    mkdirSync(dep, { recursive: true });
    writeFileSync(join(dep, "index.ts"), TEXT);
    writeFileSync(
      join(root, "tsconfig.json"),
      JSON.stringify({ ...CONFIG, include: ["node_modules/dep"] }),
    );
    expect(runCli(["tsconfig.json"], { cwd: root })).toEqual({
      code: 1,
      stdout: "",
      stderr: "tsconfig.json: no source files (node_modules is skipped)\n",
    });
    expect(read({ root: dep, name: "index.ts" })).toBe(TEXT);
  });

  test("a mistyped --dry-run fails and writes nothing", () => {
    const root = project(CONFIG, { [SOURCE]: TEXT });
    expect(runCli(["tsconfig.json", "--dryrun"], { cwd: root })).toEqual({
      code: 1,
      stdout: "",
      stderr: `unknown flag --dryrun\n${USAGE}`,
    });
    expect(read({ root, name: SOURCE })).toBe(TEXT);
  });

  test.each([[[]], [["--dry-run"]]])("without a config it prints the usage: %j", (args) => {
    const root = project(CONFIG);
    expect(runCli(args, { cwd: root })).toEqual({ code: 1, stdout: "", stderr: USAGE });
  });

  test("a dry run reports the file and writes nothing; a real run migrates it", () => {
    const root = project(CONFIG, { [SOURCE]: TEXT });
    expect(runCli(["tsconfig.json", "--dry-run"], { cwd: root })).toEqual({
      code: 0,
      stdout: `would migrate <root>/${SOURCE}\n1 file(s) to migrate\n`,
      stderr: "",
    });
    expect(read({ root, name: SOURCE })).toBe(TEXT);

    expect(runCli(["tsconfig.json"], { cwd: root })).toEqual({
      code: 0,
      stdout: `migrated <root>/${SOURCE}\n1 file(s) migrated\n`,
      stderr: "",
    });
    expect(read({ root, name: SOURCE })).toBe(run(TEXT));
  });
});
