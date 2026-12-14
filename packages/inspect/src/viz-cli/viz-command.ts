import { createProgramStore } from "../ast/programs/program-store.ts";
import { inspectModule, type ModuleOptions } from "../inspect/inspect.ts";
import { inspectFiles } from "./inspect-files.ts";
import { isPreviewFile } from "./preview-file.ts";

/** The line `mantaq-viz` prints when it is called wrong. */
export const VIZ_USAGE = "usage: mantaq-viz <files...>";

/** Everything `vizCommand` does to the world besides reading the machine files' source. */
export interface VizCommandIo {
  /** True when the absolute path names a file it can read. */
  exists: (file: string) => boolean;
  /** Imports one machine file, by absolute path, and returns its exports: a plain `import()` in the bin. */
  load: ModuleOptions["load"];
  /** One argument as an absolute path: `path.resolve` against the working folder in the bin. */
  resolve: (file: string) => string;
  /**
   * Writes the document: the only write to the real standard output. Until it runs, the bin sends what the machine
   * files print (`console.log`, `console.info`, `console.debug`, any other standard output write) to standard error.
   */
  write: (text: string) => void;
  /** Tells the reader one line, without its line break: standard error in the bin. */
  log: (line: string) => void;
  /** Records the exit code: the bin exits with it once the command is done and the document is flushed. */
  exit: (code: 0 | 1 | 2) => void;
}

/**
 * Runs `mantaq-viz <files...> > viz.json` on the arguments: usage on a flag or no argument, a log line per missing file, else one viz document
 * of every machine the files export, written whole. Any failed file or a machine-less run exits 1 with nothing written.
 * Calls `io.exit` exactly once, last; the promise never rejects for a machine file.
 */
export async function vizCommand(args: ReadonlyArray<string>, io: VizCommandIo): Promise<void> {
  if (args.length === 0 || args.some((arg) => arg.startsWith("-"))) {
    io.log(VIZ_USAGE);
    io.exit(2);
    return;
  }
  const kept = keptFiles(args, io);
  const missing: string[] = [];
  for (const file of kept) {
    if (!io.exists(file)) missing.push(file);
  }
  if (missing.length > 0) {
    for (const file of missing) {
      io.log(`mantaq-viz: ${file}: no such file`);
    }
    io.exit(1);
    return;
  }
  const programs = createProgramStore();
  const result = await inspectFiles(kept, {
    inspect: (file) => inspectModule(file, { load: io.load, programs }),
  });
  for (const failure of result.failed) {
    io.log(`mantaq-viz: ${failure.file}: could not inspect (${String(failure.error)})`);
  }
  for (const warning of result.warnings) {
    io.log(`mantaq-viz: ${warning}`);
  }
  if (result.failed.length > 0) {
    io.exit(1);
    return;
  }
  if (result.machineCount === 0) {
    io.log("mantaq-viz: no machine found");
    io.exit(1);
    return;
  }
  io.write(result.text);
  io.exit(0);
}

/** The arguments as absolute paths, preview files dropped. */
function keptFiles(args: ReadonlyArray<string>, io: VizCommandIo): string[] {
  const kept: string[] = [];
  for (const arg of args) {
    const file = io.resolve(arg);
    if (!isPreviewFile(file)) kept.push(file);
  }
  return kept;
}
