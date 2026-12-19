/** Pure helpers for the bump:check gate. */

interface Bump {
  name: string;
  level: string;
}

interface UnknownNameCheck {
  source: string;
  known: Set<string>;
}

/** `{ name, level }` per frontmatter entry; reserved `$` keys skipped. */
function extractBumps(source: string): Bump[] {
  const lines = source.split(/\r?\n/);
  if (lines[0] !== "---") return [];
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === "---");
  if (end === -1) return [];
  const bumps: Bump[] = [];
  for (const line of lines.slice(1, end)) {
    const key = /^(?:"([^"]+)"|'([^']+)'|([^\s:#"']+))\s*:\s*["']?([\w-]*)/.exec(line);
    if (key === null) continue;
    const name = key[1] ?? key[2] ?? key[3];
    if (!name.startsWith("$")) bumps.push({ name, level: key[4] });
  }
  return bumps;
}

export function extractBumpNames(source: string): string[] {
  return extractBumps(source).map((bump) => bump.name);
}

export function findUnknownNames(options: UnknownNameCheck): string[] {
  return extractBumpNames(options.source).filter((name) => !options.known.has(name));
}

/**
 * Packages a bump file would take to a new major. No package takes a major:
 * a breaking change is a minor bump (0.5 → 0.6). `@mantaq/sugar` and
 * `@mantaq/test` reached 2.x by mistake and stay there (2.0 → 2.1).
 */
export function findMajorBumps(source: string): string[] {
  return extractBumps(source)
    .filter((bump) => bump.level === "major")
    .map((bump) => bump.name);
}
