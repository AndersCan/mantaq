import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const packagesDir = join(new URL("..", import.meta.url).pathname, "packages");

function publishableManifests() {
  const found = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(packagesDir, entry.name, "package.json");
    const json = JSON.parse(readFileSync(file, "utf8"));
    if (json.private !== true) found.push({ file, json });
  }
  return found;
}

test("no publishable package lists @mantaq/core under dependencies", () => {
  for (const { file, json } of publishableManifests()) {
    assert.equal(
      json.dependencies?.["@mantaq/core"],
      undefined,
      `${file}: @mantaq/core must be a peerDependency so consumers share one copy`,
    );
  }
});
