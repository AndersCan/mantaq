import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
  concurrency?: Record<string, string | boolean>;
  jobs?: Record<string, WorkflowJob & { concurrency?: unknown }>;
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

function bumpCheckRun(): string {
  const step = load("release.yml").jobs?.check?.steps?.find((s) =>
    s.name?.startsWith("bumpy check"),
  );
  assert.ok(step?.run, "bumpy check step not found in release.yml");
  return step.run;
}

/**
 * The release check runs bash functions that decide whether a PR is a
 * version bump. The test runs those exact functions against a real git history.
 */
function gateFns(): string {
  const run = bumpCheckRun();
  const fns: string[] = [];
  for (const name of ["version_changed", "bump_files_consumed"]) {
    const pattern = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}$`, "m");
    const match = pattern.exec(run);
    assert.ok(match, `${name} function not found in release.yml`);
    fns.push(match[0]);
  }
  const helper = join(
    new URL("..", import.meta.url).pathname,
    "scripts",
    "lib",
    "bump-consumed.ts",
  );
  return [`BUMP_CONSUMED='${helper}'`, ...fns].join("\n");
}

/**
 * The `if` conditions that gate the bypass, in file order: the PR-range gate,
 * then the working-tree fallback. Tests run these exact conditions, so editing
 * either line in release.yml changes what the tests observe.
 */
function gateConditions(): string[] {
  const lines = bumpCheckRun()
    .split("\n")
    .map((line) => line.trim());
  const gateLines = lines.filter((line) => /^if .*version_changed/.test(line));
  const conditions = gateLines.map((line) => line.replace(/^if /, "").replace(/; then$/, ""));
  assert.equal(conditions.length, 2, "expected two version_changed gate lines in release.yml");
  return conditions;
}

interface RunGateOptions {
  condition: string;
  /** Base and head revs, exposed as `base` and `head` as in the workflow. */
  args?: string[];
}

/**
 * Runs one gate condition with the gate functions defined, and returns
 * "changed" or "unchanged".
 */
function runGate(dir: string, options: RunGateOptions): string {
  const { condition, args = [] } = options;
  const script = `${gateFns()}\nbase="$1" head="$2"\nif ${condition}; then echo changed; else echo unchanged; fi\n`;
  return execFileSync("bash", ["-c", script, "bash", ...args], {
    cwd: dir,
    encoding: "utf8",
  }).trim();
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
  execFileSync("git", [...gitArgs, "add", "-A"], { cwd: dir, stdio: "pipe" });
  execFileSync("git", [...gitArgs, "commit", "-q", "-m", message], { cwd: dir, stdio: "pipe" });
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
}

interface ClassifyOptions {
  after: string;
  /** Default true: the PR is `bumpy version` output, so it deletes its bump file. */
  consumed?: boolean;
  /** Name of the bump file the PR deletes. Default "feat.md". */
  bumpFile?: string;
  /** Package the deleted bump file releases. Default "demo". */
  releaseName?: string;
}

/**
 * Commits `before` then `options.after`, runs the release check functions on
 * that range, and returns "changed" or "unchanged".
 */
function classify(before: string, options: ClassifyOptions): string {
  const { after, consumed = true, bumpFile = "feat.md", releaseName = "demo" } = options;
  const dir = mkdtempSync(join(tmpdir(), "wf-test-"));
  try {
    execFileSync("git", ["init", "-q", dir]);
    if (consumed) {
      mkdirSync(join(dir, ".bumpy"));
      writeFileSync(join(dir, ".bumpy", bumpFile), `---\n"${releaseName}": minor\n---\n\nfeat\n`);
    }
    const base = commitPackageJson({ dir, body: before, message: "base" });
    if (consumed) rmSync(join(dir, ".bumpy"), { recursive: true, force: true });
    const head = commitPackageJson({ dir, body: after, message: "head" });
    return runGate(dir, { condition: gateConditions()[0], args: [base, head] });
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

void test("a hand-edited root version with no bump file does not pass the bump check", () => {
  assert.equal(classify(pkg(), { after: pkg({ version: "1.0.1" }), consumed: false }), "unchanged");
});

void test("a dependency-only edit does not bypass the bump check", () => {
  const extra = '  "dependencies": {\n    "left-pad": "1.0.0"\n  },\n';
  assert.equal(classify(pkg(), { after: pkg({ extra }) }), "unchanged");
});

void test("a hand-edited version does not pass on an unrelated deleted bump file", () => {
  assert.equal(
    classify(pkg(), {
      after: pkg({ version: "1.0.1" }),
      bumpFile: "other.md",
      releaseName: "other",
    }),
    "unchanged",
  );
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

void test("deleting only the bumpy README does not count as consuming a bump file", () => {
  assert.equal(
    classify(pkg(), { after: pkg({ version: "1.0.1" }), bumpFile: "README.md" }),
    "unchanged",
  );
});

void test("a version bump in the working tree with its bump file deleted passes the single-argument check", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-test-"));
  try {
    execFileSync("git", ["init", "-q", dir]);
    mkdirSync(join(dir, ".bumpy"));
    writeFileSync(join(dir, ".bumpy", "feat.md"), '---\n"demo": minor\n---\n\nfeat\n');
    commitPackageJson({ dir, body: pkg(), message: "base" });
    writeFileSync(join(dir, "package.json"), pkg({ version: "1.0.1" }));
    rmSync(join(dir, ".bumpy"), { recursive: true, force: true });
    const script = `${gateFns()}\nif version_changed "$1" && bump_files_consumed "$1"; then echo changed; else echo unchanged; fi\n`;
    const result = execFileSync("bash", ["-c", script, "bash", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
    assert.equal(result, "changed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

void test("a version bump with no shared history with the base does not count", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-test-"));
  function git(...args: string[]) {
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  }
  try {
    git("init", "-q", "-b", "main");
    const base = commitPackageJson({ dir, body: pkg(), message: "base" });
    git("checkout", "-q", "--orphan", "unrelated");
    const head = commitPackageJson({ dir, body: pkg({ version: "1.0.1" }), message: "bump" });
    const script = `${gateFns()}\nif version_changed "$1" "$2"; then echo changed; else echo unchanged; fi\n`;
    const result = execFileSync("bash", ["-c", script, "bash", base, head], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
    assert.equal(result, "unchanged");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
    const script = `${gateFns()}\nif version_changed "$1" "$2"; then echo changed; else echo unchanged; fi\n`;
    const result = execFileSync("bash", ["-c", script, "bash", base, head], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
    assert.equal(result, "unchanged");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Builds a repo whose base commit has a bump file, with origin/main at that
 * base, applies `change`, and runs the working-tree fallback gate.
 */
function fallbackResult(change: (dir: string) => void): string {
  const dir = mkdtempSync(join(tmpdir(), "wf-test-"));
  try {
    execFileSync("git", ["init", "-q", dir]);
    mkdirSync(join(dir, ".bumpy"));
    writeFileSync(join(dir, ".bumpy", "feat.md"), '---\n"demo": minor\n---\n\nfeat\n');
    const base = commitPackageJson({ dir, body: pkg(), message: "base" });
    execFileSync("git", ["update-ref", "refs/remotes/origin/main", base], { cwd: dir });
    change(dir);
    return runGate(dir, { condition: gateConditions()[1] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

void test("the fallback gate does not pass an uncommitted version bump that keeps its bump file", () => {
  assert.equal(
    fallbackResult((dir) => writeFileSync(join(dir, "package.json"), pkg({ version: "1.0.1" }))),
    "unchanged",
  );
});

void test("the fallback gate does not pass a committed version bump that keeps its bump file", () => {
  assert.equal(
    fallbackResult((dir) => {
      commitPackageJson({ dir, body: pkg({ version: "1.0.1" }), message: "hand edit" });
    }),
    "unchanged",
  );
});

void test("the fallback gate passes a committed version bump that deletes its bump file", () => {
  assert.equal(
    fallbackResult((dir) => {
      rmSync(join(dir, ".bumpy"), { recursive: true, force: true });
      commitPackageJson({ dir, body: pkg({ version: "1.0.1" }), message: "bump" });
    }),
    "changed",
  );
});

void test("the release check cancels superseded PR runs and never cancels pushes to main", () => {
  const workflow = load("release.yml");
  assert.equal(
    workflow.concurrency?.["cancel-in-progress"],
    "${{ github.event_name == 'pull_request' }}",
  );
  assert.equal(workflow.jobs?.check?.concurrency, undefined);
});
