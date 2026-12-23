import ts from "typescript";
import { applyEdits } from "./edits.ts";
import type { Transform } from "./edits.ts";
import { chainApi } from "./transforms/chain-api.ts";
import { declareTargets } from "./transforms/declare-targets.ts";
import { eventKey } from "./transforms/event-key.ts";

/** Every migration, oldest first. Append new breaking changes here. */
export const TRANSFORMS: readonly Transform[] = [eventKey, declareTargets, chainApi];

export interface MigrateInput {
  /** Absolute path -> current text. Only these files are rewritten; imports resolve from disk. */
  files: ReadonlyMap<string, string>;
  options: ts.CompilerOptions;
  transforms?: readonly Transform[];
}

/**
 * Disk files parsed so far, shared by every program in this process. A parsed
 * lib or dependency file never changes, so programs can reuse it, the way a
 * language service's document registry does. Without this, each program
 * re-parses the whole lib set and `@mantaq/core` types.
 */
const diskSourceFiles = new Map<string, ts.SourceFile>();

/** Whether a parsed file is what parsing it again for `language` would give. */
function isParsedFor(
  language: ts.ScriptTarget | ts.CreateSourceFileOptions,
  file: ts.SourceFile,
): boolean {
  const wanted: ts.CreateSourceFileOptions =
    typeof language === "object" ? language : { languageVersion: language };
  const isSameTarget = file.languageVersion === wanted.languageVersion;
  return isSameTarget && file.impliedNodeFormat === wanted.impliedNodeFormat;
}

function overlayHost(
  files: ReadonlyMap<string, string>,
  options: ts.CompilerOptions,
): ts.CompilerHost {
  const disk = ts.createCompilerHost(options, true);
  return {
    ...disk,
    fileExists: (path) => files.has(path) || disk.fileExists(path),
    readFile: (path) => files.get(path) ?? disk.readFile(path),
    getSourceFile: (path, language, onError) => {
      const text = files.get(path);
      if (text !== undefined) return ts.createSourceFile(path, text, language, true);
      if (!path.includes("/node_modules/")) return disk.getSourceFile(path, language, onError);
      const cached = diskSourceFiles.get(path);
      if (cached && isParsedFor(language, cached)) return cached;
      const file = disk.getSourceFile(path, language, onError);
      if (file) diskSourceFiles.set(path, file);
      return file;
    },
  };
}

function runTransform(
  transform: Transform,
  at: { files: Map<string, string>; options: ts.CompilerOptions },
): void {
  const host = overlayHost(at.files, at.options);
  const program = ts.createProgram({ rootNames: [...at.files.keys()], options: at.options, host });
  const checker = program.getTypeChecker();
  for (const [path, text] of at.files) {
    const file = program.getSourceFile(path);
    const edits = file ? transform.edits(file, checker) : [];
    if (edits.length > 0) at.files.set(path, applyEdits(text, edits));
  }
}

/**
 * Run each transform over all files, rebuilding the program between steps so
 * later transforms see earlier rewrites. Returns only the files that changed.
 */
export function migrate(input: MigrateInput): Map<string, string> {
  const files = new Map(input.files);
  for (const transform of input.transforms ?? TRANSFORMS) {
    runTransform(transform, { files, options: input.options });
  }
  return new Map([...files].filter(([path, text]) => input.files.get(path) !== text));
}
