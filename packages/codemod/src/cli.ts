#!/usr/bin/env node
/**
 * Usage: mantaq-codemod <tsconfig.json>... [--dry-run]
 *
 * Rewrites every source file of each project in place. Files belonging to
 * several projects are migrated once. A bad config or flag exits 1 before any
 * file is written. Run `vp fmt` and `vp check` afterwards:
 * the type checker is the oracle, and unresolved sites fail there on purpose.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { migrate } from "./migrate.ts";

const USAGE = "Usage: mantaq-codemod <tsconfig.json>... [--dry-run]";

interface Project {
  config: string;
  parsed: ts.ParsedCommandLine;
  /** Whether `node_modules` files were dropped from the config's matches. */
  skippedNodeModules: boolean;
}

function readProject(config: string): Project {
  const path = resolve(config);
  const read = ts.readConfigFile(path, (file) => ts.sys.readFile(file));
  const parsed = ts.parseJsonConfigFileContent(read.config ?? {}, ts.sys, dirname(path));
  // Only the segments below the config's folder count: a project may live under node_modules.
  const fileNames = parsed.fileNames.filter(
    (file) => !relative(dirname(path), file).split(sep).includes("node_modules"),
  );
  const sources = { ...parsed, fileNames };
  // Without a readable config, the errors of parsing it say nothing more.
  return {
    config,
    parsed: read.error ? { ...sources, errors: [read.error] } : sources,
    skippedNodeModules: fileNames.length < parsed.fileNames.length,
  };
}

/** What stops this project from being migrated, or undefined. */
function problemOf(project: Project): string | undefined {
  const { config, parsed, skippedNodeModules } = project;
  if (parsed.errors.length > 0) {
    const text = ts
      .formatDiagnostics(parsed.errors, {
        getCanonicalFileName: (path) => path,
        getCurrentDirectory: () => process.cwd(),
        getNewLine: () => "\n",
      })
      .trimEnd();
    return `${config}: ${text}`;
  }
  if (parsed.fileNames.length === 0) {
    const skipped = skippedNodeModules ? " (node_modules is skipped)" : "";
    return `${config}: no source files${skipped}`;
  }
  return undefined;
}

function argumentProblem(args: string[]): string | undefined {
  const unknown = args.find((arg) => arg.startsWith("--") && arg !== "--dry-run");
  if (unknown !== undefined) return `unknown flag ${unknown}\n${USAGE}`;
  if (args.every((arg) => arg.startsWith("--"))) return USAGE;
  return undefined;
}

interface MigrateOptions {
  dryRun: boolean;
}

function migrateProjects(projects: Project[], options: MigrateOptions): void {
  const { dryRun } = options;
  const seen = new Set<string>();
  let changed = 0;
  for (const { parsed } of projects) {
    const paths = parsed.fileNames.filter((path) => !seen.has(path));
    for (const path of paths) seen.add(path);
    const files = new Map(paths.map((path) => [path, readFileSync(path, "utf8")]));
    for (const [path, text] of migrate({ files, options: parsed.options })) {
      changed++;
      console.log(`${dryRun ? "would migrate" : "migrated"} ${path}`);
      if (!dryRun) writeFileSync(path, text);
    }
  }
  console.log(`${changed} file(s) ${dryRun ? "to migrate" : "migrated"}`);
}

function main(args: string[]): void {
  const wrongArguments = argumentProblem(args);
  if (wrongArguments !== undefined) {
    console.error(wrongArguments);
    process.exitCode = 1;
    return;
  }
  const configs = args.filter((arg) => !arg.startsWith("--"));
  const projects = configs.map(readProject);
  const problems = projects.flatMap((project) => problemOf(project) ?? []);
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exitCode = 1;
    return;
  }
  migrateProjects(projects, { dryRun: args.includes("--dry-run") });
}

main(process.argv.slice(2));
