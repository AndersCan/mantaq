import type { VizJson, VizRun, VizStep } from "@mantaq/viz";
import { Either } from "@mantaq/utils";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { recordedSteps, replaySteps } from "../live-page/replay.ts";
import type { FuzzTarget } from "../fuzz/run.ts";

/** Between the run name and the reason in a drop warning. */
export const RUN_DROPPED = " dropped: ";

/** A run as a test recorded it: the steps it took and the state its actor ended in. */
interface RecordedRun extends VizRun {
  end: string;
}

/** Recorded runs per machine id. */
export type RecordedRuns = Record<string, RecordedRun[]>;

/** Name of the folder, next to the test files, that holds recorded runs. */
const RUNS_DIR = "__runs__";

/**
 * Replay a raw recording on a fresh actor and keep only the steps that cannot
 * be reproduced: an internal event the replay already produced (a timer after
 * its advance, a synchronous emit after its send) is dropped, one it did not
 * (a promise result) is kept. Left when the replay ends elsewhere than the
 * test did.
 */
export function normalizeRun(target: FuzzTarget, run: RecordedRun): Either<string, VizStep[]> {
  const replayed = replaySteps(target, { steps: run.steps, effectMode: "real" });
  if (Either.isLeft(replayed)) return replayed;
  const { steps, end } = replayed[1];
  return end === run.end
    ? Either.right(steps)
    : Either.left(
        `replays to ${end}, the test ended in ${run.end}. The page builds the actor with only a VirtualClock; a test that passes other options can end elsewhere. Build this test's actor with only the clock, or give the factory defaults that act like those options.`,
      );
}

/** A recording and the steps `normalizeRun` kept of it. */
interface HeldInput {
  run: RecordedRun;
  ran: VizStep[];
}

/**
 * The steps a page that holds effects plays: `ran` (the list `normalizeRun`
 * made) unless it dropped something and a held replay of the recording still
 * ends where the test did.
 */
export function heldSteps(target: FuzzTarget, input: HeldInput): VizStep[] {
  const { run, ran } = input;
  if (ran.length === run.steps.length) return ran;
  const held = replaySteps(target, { steps: run.steps, effectMode: "held" });
  return Either.isRight(held) && held[1].end === run.end ? held[1].steps : ran;
}

/** The steps of a run the fuzzer found. */
interface FoundRun {
  steps: VizStep[];
}

/**
 * The steps a page that holds effects plays for a run the fuzzer found: what
 * only a running effect sent during it (a timer's event) is written in. The
 * fuzzer's steps when nothing is, or when the list would end elsewhere.
 */
export function foundSteps(target: FuzzTarget, options: FoundRun): VizStep[] {
  const { steps } = options;
  const recorded = recordedSteps(target, { steps });
  if (Either.isLeft(recorded)) return steps;
  return heldSteps(target, { run: { name: "", ...recorded[1] }, ran: steps });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isJson(value: unknown): value is VizJson {
  return Either.isRight(Either.from(() => JSON.stringify(value)));
}

function isStep(value: unknown): value is VizStep {
  if (!isRecord(value)) return false;
  if (value["kind"] === "advance") return typeof value["ms"] === "number" && value["ms"] >= 0;
  const actor = value["actor"];
  const actorOk =
    actor === undefined ||
    (isRecord(actor) &&
      (typeof actor["region"] === "string" ||
        (typeof actor["map"] === "string" && typeof actor["key"] === "string")));
  return (
    value["kind"] === "event" &&
    typeof value["event"] === "string" &&
    isJson(value["payload"]) &&
    actorOk
  );
}

function isRecorded(value: unknown): value is RecordedRun {
  return (
    isRecord(value) &&
    typeof value["name"] === "string" &&
    typeof value["end"] === "string" &&
    Array.isArray(value["steps"]) &&
    value["steps"].every(isStep)
  );
}

/** The disk reads `readRuns` makes; tests pass a fake. */
export interface RunsIo {
  /** File names in `path`; throws when the folder does not exist. */
  readdir(path: string): string[];
  /** The text of the file at `path`; throws when it cannot be read. */
  readFile(path: string): string;
}

const unsafeRunsIo: RunsIo = {
  readdir: (path) => readdirSync(path),
  readFile: (path) => readFileSync(path, "utf8"),
};

function readFile(file: string, io: RunsIo): { runs: RecordedRuns; warnings: string[] } {
  const name = basename(file);
  const text = Either.from(() => JSON.parse(io.readFile(file)));
  if (Either.isLeft(text) || !isRecord(text[1])) {
    return { runs: {}, warnings: [`${RUNS_DIR}/${name}: not a JSON object, ignored`] };
  }
  const entries = Object.entries(text[1]).map(([id, runs]) => {
    const list: unknown[] = Array.isArray(runs) ? runs : [];
    const valid = list.filter(isRecorded);
    const bad = Array.isArray(runs) ? list.length - valid.length : 1;
    return { id, valid, bad };
  });
  return {
    runs: Object.fromEntries(entries.map(({ id, valid }) => [id, valid])),
    warnings: entries
      .filter(({ bad }) => bad > 0)
      .map(({ id, bad }) => `${RUNS_DIR}/${name}: ${bad} malformed run(s) for "${id}" ignored`),
  };
}

/** The runs of a file that no link opens: `?run=<name>` opens the first run of a name, and an earlier file has another one. */
function hiddenRuns(earlier: ReadonlyArray<RecordedRun>, runs: RecordedRun[]): RecordedRun[] {
  return runs.filter((run) => {
    const first = earlier.find((each) => each.name === run.name);
    return first !== undefined && JSON.stringify(first) !== JSON.stringify(run);
  });
}

function hiddenText(file: string, at: { id: string; run: RecordedRun }): string {
  return `${RUNS_DIR}/${file}: run "${at.run.name}" of "${at.id}" has the name of another run in an earlier file, and a link opens that one. Rename the test.`;
}

/**
 * Every run recorded for the test files in `dir`: the `__runs__/*.json` files
 * next to them, merged by machine id in file-name order, and a warning for
 * each file or run that could not be read.
 */
export function readRuns(
  dir: string,
  io: RunsIo = unsafeRunsIo,
): { runs: RecordedRuns; warnings: string[] } {
  const listing = Either.from(() => io.readdir(join(dir, RUNS_DIR)).sort());
  if (Either.isLeft(listing)) return { runs: {}, warnings: [] };
  // A Map, so an id such as `constructor` is not looked up on Object.prototype.
  const merged = new Map<string, RecordedRun[]>();
  const warnings: string[] = [];
  for (const name of listing[1].filter((each) => each.endsWith(".json"))) {
    const read = readFile(join(dir, RUNS_DIR, name), io);
    warnings.push(...read.warnings);
    for (const [id, runs] of Object.entries(read.runs)) {
      const earlier = merged.get(id) ?? [];
      warnings.push(...hiddenRuns(earlier, runs).map((run) => hiddenText(name, { id, run })));
      merged.set(id, [...earlier, ...runs]);
    }
  }
  return { runs: Object.fromEntries(merged), warnings };
}
