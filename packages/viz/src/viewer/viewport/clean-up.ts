import { rmSync } from "node:fs";
import { Either } from "@mantaq/utils";

interface CloseAllOptions {
  /** The most time all the closes may take together. */
  waitMs: number;
}

export interface CleanUpOptions {
  /** The folder to remove. */
  folder: string;
  /** The most time all the closes may take together; 5 s by default. */
  waitMs?: number;
  /** Removes the folder. A test passes its own; the default deletes it for real. */
  remove?: (folder: string) => void;
}

/** The only place that deletes from disk; `cleanUp` reaches it through `options.remove`. */
function unsafeRemoveFolder(folder: string): void {
  rmSync(folder, { recursive: true, force: true });
}

/** Right once every close has settled; left with the first failed close, or with a timeout. */
function closeAll(
  closes: ReadonlyArray<Promise<unknown> | undefined>,
  options: CloseAllOptions,
): Promise<Either<unknown, void>> {
  const { waitMs } = options;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<Either<unknown, void>>((resolve) => {
    timer = setTimeout(
      () => resolve(Either.left(new Error(`closing did not settle within ${waitMs} ms`))),
      waitMs,
    );
  });
  const settled = Promise.allSettled(closes).then((results) => {
    const failed = results.find((each) => each.status === "rejected");
    if (!failed) return Either.right();
    return Either.left(failed.reason ?? new Error("a close failed without a reason"));
  });
  return Promise.race([settled, timedOut]).finally(() => clearTimeout(timer));
}

/**
 * Ends a browser test: waits at most `waitMs` (5 s) for every close to settle, removes the
 * folder whatever happened, and returns the first failure. A failed close is returned before
 * a failed removal, so the close error is never replaced by the removal error.
 */
export async function cleanUp(
  closes: ReadonlyArray<Promise<unknown> | undefined>,
  options: CleanUpOptions,
): Promise<Either<unknown, void>> {
  const outcome = await closeAll(closes, { waitMs: options.waitMs ?? 5_000 });
  const remove = options.remove ?? unsafeRemoveFolder;
  const removal = Either.from(() => {
    remove(options.folder);
    return true;
  });
  if (Either.isLeft(outcome)) return outcome;
  if (Either.isLeft(removal)) return removal;
  return Either.right();
}
