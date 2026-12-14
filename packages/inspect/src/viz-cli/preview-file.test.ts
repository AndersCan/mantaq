import { describe, expect, test } from "vite-plus/test";
import { isPreviewFile } from "./preview-file.ts";

describe("isPreviewFile", () => {
  test("is true only for a path ending in .preview.ts", () => {
    expect(
      [
        "src/door.preview.ts",
        "/app/door.ts",
        "door.preview.tsx",
        "preview.ts",
        "a.preview.ts.bak",
      ].map((file) => isPreviewFile(file)),
    ).toEqual([true, false, false, false, false]);
  });
});
