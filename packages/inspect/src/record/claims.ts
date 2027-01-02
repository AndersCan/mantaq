import { Either } from "@mantaq/utils";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { isMainThread } from "node:worker_threads";
import { config } from "../config.ts";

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

/**
 * `js` or `jsx` for compiled output, undefined for TypeScript (`.ts`, `.tsx`). A `.js` and a `.jsx`
 * beside each other are of different kinds, so each is compared with the other like with a TypeScript file.
 */
function kindOf(name: string): string | undefined {
  return /\.[cm]?(jsx?)$/.exec(name)?.[1];
}

function changedAt(path: string): number | undefined {
  return statSync(path, { throwIfNoEntry: false })?.mtimeMs;
}

function readClaim(path: string): Claim | undefined {
  const read = Either.from((): Claim => JSON.parse(readFileSync(path, "utf8")));
  return Either.isLeft(read) ? undefined : read[1];
}

/** The recorded tests of a claim, as `id` and `name` pairs. */
function namesOf(runs: string): Set<string> {
  const read = Either.from((): Record<string, { name: string }[]> => JSON.parse(runs));
  if (Either.isLeft(read)) return new Set();
  return new Set(
    Object.entries(read[1]).flatMap(([id, list]) => list.map((each) => `${id}\n${each.name}`)),
  );
}

/** One set holds the other: two copies of a test file reach the same tests in the same order. */
function nested(a: Set<string>, b: Set<string>): boolean {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  return [...small].every((each) => big.has(each));
}

/**
 * Whether another file's claim clashes with ours, when both are the same kind and record one runs file.
 * Compiled output beside its source records the same runs. Before either ends, a copy has only got
 * further, so its tests are a subset of the other's. Without CI nothing is compared to the file, so a
 * clash found here stops the write before it happens.
 */
function clashesWith(other: Claim, name: string, mine: Claim, self: string): boolean {
  if (other.call !== mine.call || other.at < mine.changed) return false;
  // Of two files whose tests differ, only the one that claimed later withdraws; the earlier keeps its runs.
  const later = other.at < mine.at || (other.at === mine.at && name < self);
  if (!config.ci && !nested(namesOf(other.runs), namesOf(mine.runs))) return later;
  return mine.done && other.done && other.runs !== mine.runs && later;
}

/** Whether another file of this call recorded every test of ours and more, as a copy that is further along has. */
function covers(other: Claim, mine: Claim): boolean {
  if (other.call !== mine.call || other.at < mine.changed) return false;
  const [theirs, ours] = [namesOf(other.runs), namesOf(mine.runs)];
  return theirs.size > ours.size && nested(theirs, ours);
}

interface Claimed {
  /** Another test file that records to the same runs file. */
  clash: string | undefined;
  /** Another file recorded all these tests and more: writing ours would drop some of its runs. */
  covered: boolean;
}

/** Notes what `testPath` recorded, and compares it with the other test files of the same runs file. */
export function claimRuns(options: ClaimRunsOptions): Claimed {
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
  let covered = false;
  const clash = readdirSync(folder).find((name) => {
    if (name === self || name.startsWith(".")) return false;
    const other = readClaim(join(folder, name));
    if (other === undefined || other.changed !== changedAt(join(dirname(testPath), name))) {
      return false;
    }
    if (kindOf(name) === kindOf(self)) return true;
    covered ||= covers(other, mine);
    return clashesWith(other, name, mine, self);
  });
  // The file that clashes withdraws its note, so the other file never sees it and keeps its runs whole.
  if (clash !== undefined) rmSync(join(folder, self), { force: true });
  return { clash, covered };
}
