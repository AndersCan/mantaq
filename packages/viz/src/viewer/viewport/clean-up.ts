import { rmSync } from "node:fs";
import { Either } from "@mantaq/utils";

export interface CleanUpOptions {
  /** The folder to remove. */
  folder: string;
  /** Removes the folder; a test passes its own. */
  remove?: (folder: string) => void;
}

/**
 * Ends a browser test: waits at most 5 s for every close, removes the folder whatever
 * happened, and returns the first failure. A failed close comes before a close that did not
 * settle in time, and that before a failed removal. An error a close gives after the 5 s is lost:
 * the timeout is returned instead.
 */
export async function cleanUp(
  closes: ReadonlyArray<Promise<unknown> | undefined>,
  options: CleanUpOptions,
): Promise<Either<unknown, void>> {
  const timeout = new Error("closing did not settle within 5000 ms");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timeout), 5_000);
  });
  const results = await Promise.allSettled(closes.map((close) => Promise.race([close, timedOut])));
  clearTimeout(timer);
  const remove =
    options.remove ?? ((folder: string) => rmSync(folder, { recursive: true, force: true }));
  const removal = Either.from(() => {
    remove(options.folder);
    return true;
  });
  const failures = results.filter((each) => each.status === "rejected");
  const failed = failures.find((each) => each.reason !== timeout) ?? failures[0];
  if (failed) return Either.left(failed.reason || new Error("a close failed without a reason"));
  if (Either.isLeft(removal)) return removal;
  return Either.right();
}
