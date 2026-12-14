import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const packagesDir = join(new URL("..", import.meta.url).pathname, "packages");

interface PackageManifest {
  private?: boolean;
  dependencies?: Record<string, string>;
}

function publishableManifests() {
  const found: { file: string; json: PackageManifest }[] = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(packagesDir, entry.name, "package.json");
    const json: PackageManifest = JSON.parse(readFileSync(file, "utf8"));
    if (json.private !== true) found.push({ file, json });
  }
  return found;
}

void test("no publishable package lists @mantaq/core under dependencies", () => {
  for (const { file, json } of publishableManifests()) {
    assert.equal(
      json.dependencies?.["@mantaq/core"],
      undefined,
      `${file}: @mantaq/core must be a peerDependency so consumers share one copy`,
    );
  }
});
