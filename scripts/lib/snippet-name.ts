/**
 * Maps a repo-relative path to a file-name stem for generated snippets.
 * Letters and digits pass through; every other character becomes `_<hex code point>x`,
 * so the mapping is one-to-one and the stem never contains `__`.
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
  return out;
}
