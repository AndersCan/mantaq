import { describe, expect, test } from "vite-plus/test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Either } from "@mantaq/utils";
import { cleanUp } from "./clean-up.ts";

function freshFolder(): string {
  return mkdtempSync(join(tmpdir(), "viz-clean-up-"));
}

describe("cleanUp", () => {
  test("closes everything and removes the real folder", async () => {
    const folder = freshFolder();
    const result = await cleanUp([Promise.resolve(), undefined], { folder });
    expect(Either.isRight(result)).toBe(true);
    expect(existsSync(folder)).toBe(false);
  });

  test("returns the close error and still removes the folder", async () => {
    const removed: string[] = [];
    const closeError = new Error("browser close failed");
    const result = await cleanUp([Promise.reject(closeError)], {
      folder: "/unused",
      remove: (path) => removed.push(path),
    });
    expect(Either.getLeft(result)).toBe(closeError);
    expect(removed).toEqual(["/unused"]);
  });

  test("a failed close is returned before a failed removal", async () => {
    const closeError = new Error("browser close failed");
    const result = await cleanUp([Promise.reject(closeError)], {
      folder: "/unused",
      remove: () => {
        throw new Error("EBUSY: rmSync cache dir");
      },
    });
    expect(Either.getLeft(result)).toBe(closeError);
  });

  test("a failed removal is returned when every close succeeded", async () => {
    const removeError = new Error("EBUSY: rmSync cache dir");
    const result = await cleanUp([Promise.resolve()], {
      folder: "/unused",
      remove: () => {
        throw removeError;
      },
    });
    expect(Either.getLeft(result)).toBe(removeError);
  });

  test("a close that rejects without a reason is reported with a message", async () => {
    const reasons = [undefined, false, 0, ""];
    const results = await Promise.all(
      reasons.map((reason) =>
        cleanUp([Promise.reject(reason)], { folder: "/unused", remove: () => {} }),
      ),
    );
    for (const result of results) {
      expect(Either.getLeft(result)).toEqual(new Error("a close failed without a reason"));
    }
  });

  test("a close that never settles is given up after 5 s, and the folder is still removed", async () => {
    const removed: string[] = [];
    const result = await cleanUp([new Promise<void>(() => {})], {
      folder: "/unused",
      remove: (path) => removed.push(path),
    });
    expect(Either.getLeft(result)).toEqual(new Error("closing did not settle within 5000 ms"));
    expect(removed).toEqual(["/unused"]);
  }, 15_000);

  test("a close that failed is returned when another never settles", async () => {
    const closeError = new Error("server close failed");
    const result = await cleanUp([new Promise<void>(() => {}), Promise.reject(closeError)], {
      folder: "/unused",
      remove: () => {},
    });
    expect(Either.getLeft(result)).toBe(closeError);
  }, 15_000);
});
