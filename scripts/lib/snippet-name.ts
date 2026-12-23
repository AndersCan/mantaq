import { createHash } from "node:crypto";

/** Leaves room for the `__C12.ts` or `__L1234.ts` that docs-check appends, within the 255 bytes of a file name. */
const MAX_LENGTH = 200;

/**
 * Maps a repo-relative path to a file-name stem for generated snippets.
 * Letters and digits pass through; every other character becomes `_<hex code point>x`,
 * so the mapping is one-to-one and the stem never contains `__`.
 * A longer stem is cut and ends in `_sha<hash of the path>`; no escape starts with `_s`, so it matches no short one.
 */
export function snippetName(relativePath: string): string {
  let out = "";
  for (const char of relativePath) {
    if (/[A-Za-z0-9]/.test(char)) {
      out += char;
      continue;
    }
    const hex = (char.codePointAt(0) ?? 0).toString(16);
    out += `_${hex}x`;
  }
  if (out.length <= MAX_LENGTH) return out;
  const hash = createHash("sha256").update(relativePath).digest("hex");
  const suffix = `_sha${hash}`;
  return out.slice(0, MAX_LENGTH - suffix.length).replace(/_$/, "") + suffix;
}
