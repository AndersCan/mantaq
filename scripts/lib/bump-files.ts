/** Pure helpers for the bump:check gate. */
import { parseBumpFile } from "@varlock/bumpy";

interface Bump {
  name: string;
  level: string;
}

interface UnknownNameCheck {
  source: string;
  known: Set<string>;
}

/** Releases bumpy reads from a bump file. A file bumpy cannot read has none. */
function extractBumps(source: string, id: string): Bump[] {
  const releases = parseBumpFile(source, id).bumpFile?.releases ?? [];
  return releases.map((release) => ({ name: release.name, level: release.type }));
}

/** Bumpy's own parse errors for a bump file: empty means bumpy reads it. */
export function findBumpProblems(source: string, id: string): string[] {
  return parseBumpFile(source, id).errors;
}

export function extractBumpNames(source: string): string[] {
  return extractBumps(source, "bump file").map((bump) => bump.name);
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
  return extractBumps(source, "bump file")
    .filter((bump) => bump.level === "major")
    .map((bump) => bump.name);
}
