/**
 * Names a barrel file exposes publicly. For `export { Local as Public }` the
 * public name is the one after `as`, since that is what importers see.
 */
export function exportedNames(indexText: string): Set<string> {
  const specifiers = [...indexText.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)].flatMap((m) =>
    m[1].split(","),
  );
  const declared = [...indexText.matchAll(/\bexport\s+const\s+(\w+)/g)].map((m) => m[1]);
  const namespaces = [...indexText.matchAll(/\bexport\s+\*\s+as\s+(\w+)/g)].map((m) => m[1]);
  const names = [
    ...specifiers.map((s) => {
      const parts = s.trim().split(/\s+as\s+/);
      return parts[parts.length - 1].trim();
    }),
    ...declared,
    ...namespaces,
  ];
  return new Set(names.filter(Boolean));
}
