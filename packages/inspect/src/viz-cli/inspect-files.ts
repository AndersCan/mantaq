import type { VizMachine } from "@mantaq/viz";
import { serializeViz } from "@mantaq/viz";
import type { InspectedModule } from "../inspect/inspect.ts";
import { vizDocument } from "../inspect/inspect.ts";

export interface InspectFilesOptions {
  /** Inspects one file: `inspectFile` (inspect/load.ts) in the Vite build, `inspectModule` (inspect/inspect.ts) in the CLI. */
  inspect: (file: string) => Promise<InspectedModule>;
}

/** What inspecting several files gives: one document of all their machines. */
export interface InspectedFiles {
  /** The viz document's text, as `viz.json` holds it. */
  text: string;
  /** How many machines the document holds. */
  machineCount: number;
  warnings: string[];
  /** Each file whose inspection threw or rejected, and what it threw. */
  failed: Array<{ file: string; error: unknown }>;
}

type Settled =
  | { kind: "fulfilled"; inspected: InspectedModule }
  | { kind: "failed"; error: unknown };

interface SettledFile {
  file: string;
  settled: Settled;
}

interface InspectInOrderOptions {
  files: string[];
  inspect: InspectFilesOptions["inspect"];
}

interface SettleOptions {
  inspect: InspectFilesOptions["inspect"];
}

/**
 * Inspects each distinct file, sorted, one at a time, into one viz document. A file whose inspection throws or rejects
 * lands in `failed` and the rest still run; the promise never rejects.
 */
export function inspectFiles(
  files: ReadonlyArray<string>,
  options: InspectFilesOptions,
): Promise<InspectedFiles> {
  return inspectInOrder({ files: [...new Set(files)].sort(), inspect: options.inspect });
}

/** Each file is inspected only after the one before settled: the calls share one program store. */
async function inspectInOrder(options: InspectInOrderOptions): Promise<InspectedFiles> {
  const settledFiles = await options.files.reduce<Promise<SettledFile[]>>(
    (previous, file) =>
      previous.then(async (done) => {
        done.push({ file, settled: await settle(file, { inspect: options.inspect }) });
        return done;
      }),
    Promise.resolve([]),
  );
  const machines: VizMachine[] = [];
  const warnings: string[] = [];
  const failed: InspectedFiles["failed"] = [];
  for (const { file, settled } of settledFiles) {
    if (settled.kind === "failed") {
      failed.push({ file, error: settled.error });
    } else {
      machines.push(...settled.inspected.machines);
      warnings.push(...settled.inspected.warnings);
    }
  }
  return {
    text: serializeViz(vizDocument(machines)),
    machineCount: machines.length,
    warnings,
    failed,
  };
}

/** Runs one inspection; a synchronous throw becomes a rejection, so both failure paths settle the same way. */
function settle(file: string, options: SettleOptions): Promise<Settled> {
  return new Promise<InspectedModule>((resolve) => {
    resolve(options.inspect(file));
  }).then(
    (inspected): Settled => ({ kind: "fulfilled", inspected }),
    (error: unknown): Settled => ({ kind: "failed", error }),
  );
}
