import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { parse } from "yaml";
import { test } from "node:test";
import { tmpdir } from "node:os";

const workflowDir = join(new URL("..", import.meta.url).pathname, ".github", "workflows");
const workflowFiles = readdirSync(workflowDir).filter((f) => f.endsWith(".yml"));

function load(file) {
  return parse(readFileSync(join(workflowDir, file), "utf8"));
}

test("every uses: line is pinned to a full commit SHA with a version comment", () => {
  for (const file of workflowFiles) {
    const text = readFileSync(join(workflowDir, file), "utf8");
    const uses = text.split("\n").filter((line) => /^\s*-?\s*uses:/.test(line));
    for (const line of uses) {
      const trimmed = line.trim();
      assert.match(line, /@[0-9a-f]{40} # \S+/, `${file}: not SHA-pinned: ${trimmed}`);
    }
  }
});

test("ci.yml sets a top-level read-only token permission", () => {
  assert.deepEqual(load("ci.yml").permissions, { contents: "read" });
});

test("every workflow file parses and declares jobs", () => {
  for (const file of workflowFiles) {
    const doc = load(file);
    assert.ok(doc.jobs && Object.keys(doc.jobs).length > 0, `${file} has no jobs`);
  }
});

/**
 * The release check runs a bash function that decides whether a PR is a
 * version bump. The test runs that exact function against a real git history.
 */
function versionChangedFn() {
  const step = load("release.yml").jobs.check.steps.find((s) => s.name?.startsWith("bumpy check"));
  const match = step.run.match(/^version_changed\(\) \{\n[\s\S]*?^\}$/m);
  assert.ok(match, "version_changed function not found in release.yml");
  return match[0];
}

/**
 * @typedef {object} CommitOptions
 * @property {string} dir
 * @property {string} body
 * @property {string} message
 */

/**
 * Writes package.json in dir, commits it, and returns the new HEAD.
 * @param {CommitOptions} options
 * @returns {string}
 */
function commitPackageJson(options) {
  const { dir, body, message } = options;
  writeFileSync(join(dir, "package.json"), body);
  const gitArgs = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
  execFileSync("git", [...gitArgs, "add", "package.json"], { cwd: dir, stdio: "pipe" });
  execFileSync("git", [...gitArgs, "commit", "-q", "-m", message], { cwd: dir, stdio: "pipe" });
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
}

/**
 * @typedef {object} ClassifyOptions
 * @property {string} after
 */

/**
 * Commits `before` then `options.after`, runs the release check function on
 * that range, and returns "changed" or "unchanged".
 * @param {string} before
 * @param {ClassifyOptions} options
 * @returns {string}
 */
function classify(before, options) {
  const dir = mkdtempSync(join(tmpdir(), "wf-test-"));
  try {
    execFileSync("git", ["init", "-q", dir]);
    const base = commitPackageJson({ dir, body: before, message: "base" });
    const head = commitPackageJson({ dir, body: options.after, message: "head" });
    const script = `${versionChangedFn()}\nif version_changed "$1" "$2"; then echo changed; else echo unchanged; fi\n`;
    return execFileSync("bash", ["-c", script, "bash", base, head], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * @typedef {object} PkgOptions
 * @property {string} [version]
 * @property {string} [extra]
 */

/**
 * @param {PkgOptions} [options]
 * @returns {string}
 */
function pkg(options = {}) {
  const { version = "1.0.0", extra = "" } = options;
  return `{\n  "name": "demo",\n  "version": "${version}",\n${extra}  "private": true\n}\n`;
}

test("a root version bump counts as a version change", () => {
  assert.equal(classify(pkg(), { after: pkg({ version: "1.0.1" }) }), "changed");
});

test("a dependency-only edit does not bypass the bump check", () => {
  const extra = '  "dependencies": {\n    "left-pad": "1.0.0"\n  },\n';
  assert.equal(classify(pkg(), { after: pkg({ extra }) }), "unchanged");
});

test("a nested version key does not bypass the bump check", () => {
  const extra = '  "config": {\n    "version": "9.9.9"\n  },\n';
  assert.equal(classify(pkg(), { after: pkg({ extra }) }), "unchanged");
});
