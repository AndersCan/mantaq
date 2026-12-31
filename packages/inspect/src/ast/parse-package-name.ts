/** The `name` of a package.json text, or undefined when it has none or is not valid JSON. */
export function parsePackageName(text: string): string | undefined {
  const manifest = parseJson(text);
  const isObject = typeof manifest === "object" && manifest !== null;
  if (!isObject || !("name" in manifest)) return undefined;
  return typeof manifest.name === "string" ? manifest.name : undefined;
}

/** The parsed JSON, or undefined when the text is not valid JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
