import { Either } from "@mantaq/utils";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isMainThread } from "node:worker_threads";

/** What one test file last recorded, kept in the temp folder for the other files of its runs file. */
interface Claim {
  /** The vitest process, the same for every worker of one `vitest` call. */
  call: number;
  /** When the test file was last changed: a claim of an older version says nothing. */
  changed: number;
  at: number;
  done: boolean;
  runs: string;
}

interface ClaimRunsOptions {
  testPath: string;
  file: string;
  runs: string;
  done: boolean;
}

const USER = process.getuid?.() ?? "user";

/** One per user, whose own files it holds. The number is the version of `Claim`: raise it when that changes. */
const FOLDER = `mantaq-runs-1-${USER}`;

const COMPILED = /\.[cm]?jsx?$/;

function changedAt(path: string): number | undefined {
  return statSync(path, { throwIfNoEntry: false })?.mtimeMs;
}

function readClaim(path: string): Claim | undefined {
  const read = Either.from((): Claim => JSON.parse(readFileSync(path, "utf8")));
  return Either.isLeft(read) ? undefined : read[1];
}

/** Notes what `testPath` recorded, and names another test file that records to the same runs file. */
export function claimRuns(options: ClaimRunsOptions): string | undefined {
  const { testPath, file, runs, done } = options;
  const self = basename(testPath);
  const folder = join(tmpdir(), FOLDER, createHash("sha256").update(file).digest("hex"));
  const call = isMainThread ? process.ppid : process.pid;
  const changed = changedAt(testPath) ?? 0;
  mkdirSync(folder, { recursive: true });
  const mine: Claim = { call, changed, at: Date.now(), done, runs };
  // Written whole, then read the others: of two files at the same moment, one always sees the other.
  const draft = join(folder, `.${process.pid}-${self}`);
  writeFileSync(draft, JSON.stringify(mine));
  renameSync(draft, join(folder, self));
  return readdirSync(folder).find((name) => {
    if (name === self || name.startsWith(".")) return false;
    const other = readClaim(join(folder, name));
    if (other === undefined || other.changed !== changedAt(join(dirname(testPath), name))) {
      return false;
    }
    if (COMPILED.test(name) === COMPILED.test(self)) return true;
    // Compiled output beside its source records the same runs: compare both once they have ended.
    const same = other.call === call && other.at >= changed;
    return same && done && other.done && other.runs !== runs;
  });
}
