/** The `name` of a package.json text, or undefined when it has none. */
export function parsePackageName(text: string): string | undefined {
  const manifest: unknown = JSON.parse(text);
  const isObject = typeof manifest === "object" && manifest !== null;
  if (!isObject || !("name" in manifest)) return undefined;
  return typeof manifest.name === "string" ? manifest.name : undefined;
}
