import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { parse } from "yaml";
import { test } from "node:test";
import { tmpdir } from "node:os";

const workflowDir = join(new URL("..", import.meta.url).pathname, ".github", "workflows");
const workflowFiles = readdirSync(workflowDir).filter((f) => f.endsWith(".yml"));

interface WorkflowStep {
  name?: string;
  run?: string;
}

interface WorkflowJob {
  steps?: WorkflowStep[];
}

interface WorkflowFile {
  permissions?: Record<string, string>;
  jobs?: Record<string, WorkflowJob>;
}

function load(file: string): WorkflowFile {
  const doc: WorkflowFile = parse(readFileSync(join(workflowDir, file), "utf8"));
  return doc;
}

void test("every uses: line is pinned to a full commit SHA with a version comment", () => {
  for (const file of workflowFiles) {
    const text = readFileSync(join(workflowDir, file), "utf8");
    const uses = text.split("\n").filter((line) => /^\s*-?\s*uses:/.test(line));
    for (const line of uses) {
      const trimmed = line.trim();
      assert.match(line, /@[0-9a-f]{40} # \S+/, `${file}: not SHA-pinned: ${trimmed}`);
    }
  }
});

void test("ci.yml sets a top-level read-only token permission", () => {
  assert.deepEqual(load("ci.yml").permissions, { contents: "read" });
});

void test("every workflow file parses and declares jobs", () => {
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
  const step = load("release.yml").jobs?.check?.steps?.find((s) =>
    s.name?.startsWith("bumpy check"),
  );
  assert.ok(step?.run, "bumpy check step not found in release.yml");
  const match = step.run.match(/^version_changed\(\) \{\n[\s\S]*?^\}$/m);
  assert.ok(match, "version_changed function not found in release.yml");
  return match[0];
}

interface CommitOptions {
  dir: string;
  body: string;
  message: string;
}

/**
 * Writes package.json in dir, commits it, and returns the new HEAD.
 */
function commitPackageJson(options: CommitOptions): string {
  const { dir, body, message } = options;
  writeFileSync(join(dir, "package.json"), body);
  const gitArgs = ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false"];
  execFileSync("git", [...gitArgs, "add", "package.json"], { cwd: dir, stdio: "pipe" });
  execFileSync("git", [...gitArgs, "commit", "-q", "-m", message], { cwd: dir, stdio: "pipe" });
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
}

interface ClassifyOptions {
  after: string;
}

/**
 * Commits `before` then `options.after`, runs the release check function on
 * that range, and returns "changed" or "unchanged".
 */
function classify(before: string, options: ClassifyOptions): string {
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

interface PkgOptions {
  version?: string;
  extra?: string;
}

function pkg(options: PkgOptions = {}): string {
  const { version = "1.0.0", extra = "" } = options;
  return `{\n  "name": "demo",\n  "version": "${version}",\n${extra}  "private": true\n}\n`;
}

void test("a root version bump counts as a version change", () => {
  assert.equal(classify(pkg(), { after: pkg({ version: "1.0.1" }) }), "changed");
});

void test("a dependency-only edit does not bypass the bump check", () => {
  const extra = '  "dependencies": {\n    "left-pad": "1.0.0"\n  },\n';
  assert.equal(classify(pkg(), { after: pkg({ extra }) }), "unchanged");
});

void test("a nested version key does not bypass the bump check", () => {
  const extra = '  "config": {\n    "version": "9.9.9"\n  },\n';
  assert.equal(classify(pkg(), { after: pkg({ extra }) }), "unchanged");
});

void test("a minified root version bump counts as a version change", () => {
  const before = '{"name":"demo","version":"1.0.0","private":true}\n';
  const after = '{"name":"demo","version":"1.0.1","private":true}\n';
  assert.equal(classify(before, { after }), "changed");
});

void test("a tab-indented root version bump counts as a version change", () => {
  const before = '{\n\t"name": "demo",\n\t"version": "1.0.0",\n\t"private": true\n}\n';
  const after = '{\n\t"name": "demo",\n\t"version": "1.0.1",\n\t"private": true\n}\n';
  assert.equal(classify(before, { after }), "changed");
});

void test("a version bump merged to main after the PR branched does not count", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-test-"));
  function git(...args: string[]) {
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  }
  try {
    git("init", "-q", "-b", "main");
    commitPackageJson({ dir, body: pkg(), message: "base" });
    git("checkout", "-q", "-b", "feat");
    const extra = '  "dependencies": {\n    "left-pad": "1.0.0"\n  },\n';
    const head = commitPackageJson({ dir, body: pkg({ extra }), message: "dep" });
    git("checkout", "-q", "main");
    const base = commitPackageJson({ dir, body: pkg({ version: "1.0.1" }), message: "bump" });
    const script = `${versionChangedFn()}\nif version_changed "$1" "$2"; then echo changed; else echo unchanged; fi\n`;
    const result = execFileSync("bash", ["-c", script, "bash", base, head], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
    assert.equal(result, "unchanged");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
