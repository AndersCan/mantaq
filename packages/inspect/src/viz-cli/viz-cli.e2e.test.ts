import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { mantaqViz } from "../vite/vite.ts";
import { VIZ_USAGE } from "./viz-command.ts";

const FIXTURES = join(import.meta.dirname, "..", "fixtures");
const BIN = join(import.meta.dirname, "viz-cli.ts");
const built: string[] = [];

interface Ran {
  /** The exit code; -1 when a signal ended it. */
  code: number;
  stdout: string;
  stderr: string;
}

interface RunBinOptions {
  cwd: string;
}

/** Runs the bin with plain Node, as a user's shell would. */
function runBin(args: string[], options: RunBinOptions): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd: options.cwd });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("close", (code) => {
      done({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** `viz.json` as `vite build` with `mantaqViz` writes it for `machines`, with the plugin's default fuzzing. */
async function builtViz(machines: string[]): Promise<string> {
  const out = mkdtempSync(join(tmpdir(), "mantaq-viz-"));
  built.push(out);
  await build({
    root: FIXTURES,
    configFile: false,
    logLevel: "silent",
    build: { outDir: out, emptyOutDir: true, minify: false },
    plugins: [mantaqViz({ machines, base: "/" })],
  });
  return readFileSync(join(out, "viz.json"), "utf8");
}

afterAll(() => {
  for (const out of built) rmSync(out, { recursive: true, force: true });
});

describe("mantaq-viz", () => {
  test("writes the same viz.json as vite build, without Vite, whatever the order of the files", async () => {
    const [ran, viaVite] = await Promise.all([
      runBin(["retry.ts", "credit.ts", "./retry.ts"], { cwd: FIXTURES }),
      builtViz(["retry.ts", "credit.ts"]),
    ]);
    expect(ran).toEqual({ code: 0, stdout: viaVite, stderr: "" });
  }, 60_000);

  test("sends what a machine file prints to standard error, never into the document", async () => {
    const [noisy, quiet] = await Promise.all([
      runBin(["noisy.ts"], { cwd: FIXTURES }),
      runBin(["retry.ts"], { cwd: FIXTURES }),
    ]);
    expect(noisy).toEqual({ code: 0, stdout: quiet.stdout, stderr: "noisy: loaded\n" });
  });

  test("names a file that does not exist, exits 1 and writes nothing", async () => {
    expect(await runBin(["retry.ts", "missing.ts"], { cwd: FIXTURES })).toEqual({
      code: 1,
      stdout: "",
      stderr: `mantaq-viz: ${join(FIXTURES, "missing.ts")}: no such file\n`,
    });
  });

  test("with no file, prints the usage line and exits 2", async () => {
    expect(await runBin([], { cwd: FIXTURES })).toEqual({
      code: 2,
      stdout: "",
      stderr: `${VIZ_USAGE}\n`,
    });
  });
});
