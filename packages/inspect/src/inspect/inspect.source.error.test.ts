import { describe, expect, test } from "vite-plus/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { EXAMPLE_ROOT } from "./examples.ts";
import { expectNoDesignErrors } from "../gate/gate.ts";
import { inspect } from "./inspect.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { vagueNames } from "../fixtures/vague-names.ts";

const FIXTURES = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures");

describe("inspect: an existing source file is read, whatever its extension", () => {
  test("an existing .mjs source is not reported as not found", () => {
    const folder = mkdtempSync(join(tmpdir(), "inspect-mjs-"));
    try {
      const file = join(folder, "vision-guard.mjs");
      writeFileSync(file, "export const vagueNames = {};\n");
      const { unreadSource } = inspect({
        machine: vagueNames,
        source: { file, root: folder },
        fuzz: false,
      });
      expect(unreadSource).not.toBe(`source not found: ${file}`);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("inspect: a source file that does not define the machine is reported", () => {
  const wrongFile = join(FIXTURES, "documented.ts");

  test("inspect names the file as not defining the machine", () => {
    const { unreadSource } = inspect({
      machine: vagueNames,
      source: { file: wrongFile, root: EXAMPLE_ROOT },
      fuzz: false,
    });
    expect(unreadSource).toBe(`${wrongFile} does not define machine "vagueNames"`);
  });

  test("expectNoDesignErrors fails when the source file does not define the machine", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: vagueNames,
        source: { file: wrongFile, root: EXAMPLE_ROOT },
        fuzz: false,
      }),
    ).toThrow(/vagueNames/);
  });
});
