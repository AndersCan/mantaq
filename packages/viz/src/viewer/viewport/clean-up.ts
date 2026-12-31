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
 * happened, and returns the first failure. A failed close comes before a failed removal.
 */
export async function cleanUp(
  closes: ReadonlyArray<Promise<unknown> | undefined>,
  options: CleanUpOptions,
): Promise<Either<unknown, void>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<PromiseSettledResult<unknown>[]>((resolve) => {
    timer = setTimeout(
      () =>
        resolve([
          { status: "rejected", reason: new Error("closing did not settle within 5000 ms") },
        ]),
      5_000,
    );
  });
  const results = await Promise.race([Promise.allSettled(closes), timedOut]);
  clearTimeout(timer);
  const remove =
    options.remove ?? ((folder: string) => rmSync(folder, { recursive: true, force: true }));
  const removal = Either.from(() => {
    remove(options.folder);
    return true;
  });
  const failed = results.find((each): each is PromiseRejectedResult => each.status === "rejected");
  if (failed) return Either.left(failed.reason ?? new Error("a close failed without a reason"));
  if (Either.isLeft(removal)) return removal;
  return Either.right();
}
