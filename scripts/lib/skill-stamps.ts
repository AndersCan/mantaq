interface StampOptions {
  /** The version of each published package, by name. */
  versions: ReadonlyMap<string, string>;
}

interface StampCheck {
  /** Whether any line stamps a version. */
  isStamped: boolean;
  problems: { line: number; message: string }[];
}

/**
 * A package, with an optional subpath (`@mantaq/inspect/vite`), and the version after it, which may
 * be in backticks or on the next line.
 */
const NAMED = /(@mantaq\/[\w-]+(?:\/[\w-]+)*)`?(?:(?:@|:?\s*)`?v?(\d+\.\d+))?/g;

/**
 * Checks the "Written against" lines of a skill file. A stamp is a line with a version, from the
 * "Written against" line down to a blank line, heading, list item or another "Written against".
 * Each package it names needs the workspace's major.minor. A line without a version is prose.
 */
export function checkStamps(source: string, options: StampOptions): StampCheck {
  const problems: StampCheck["problems"] = [];
  let isStamped = false;
  const lines = source.split(/\r\n|\r|\n/);
  for (const [start, first] of lines.entries()) {
    if (!/written against/i.test(first)) continue;
    const named = namesInStamp(lines, { start });
    const stamped = new Set<number>();
    for (const each of named) {
      if (each.version !== undefined) stamped.add(each.line);
    }
    if (stamped.size > 0) isStamped = true;
    for (const { line, pkg, version } of named) {
      if (!stamped.has(line)) continue;
      const actual = options.versions.get(packageName(pkg));
      if (actual === undefined) {
        problems.push({ line, message: `${pkg} is not a published workspace package` });
      } else if (version !== actual.split(".").slice(0, 2).join(".")) {
        const found = version === undefined ? "has no version" : `stamped ${version}`;
        problems.push({ line, message: `${pkg} ${found}, workspace has ${actual}` });
      }
    }
  }
  return { isStamped, problems };
}

interface NamesInStampOptions {
  /** Index of the "Written against" line that starts the stamp. */
  start: number;
}

interface NamedPackage {
  line: number;
  pkg: string;
  version: string | undefined;
}

/** The packages named in the stamp that starts at `options.start`, each with its 1-based line. */
function namesInStamp(lines: string[], options: NamesInStampOptions): NamedPackage[] {
  const { start } = options;
  let after = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (endsStamp(lines[index])) {
      after = index;
      break;
    }
  }
  const regionLines = lines.slice(start, after);
  const region = regionLines.join("\n");
  const named: NamedPackage[] = [];
  for (const match of region.matchAll(NAMED)) {
    const [, pkg, version] = match;
    const beforeLines = region.slice(0, match.index).split("\n");
    named.push({ line: start + beforeLines.length, pkg, version });
  }
  return named;
}

/** The package a name belongs to: `@mantaq/inspect/vite` is `@mantaq/inspect`. */
function packageName(name: string): string {
  const [scope, bare] = name.split("/");
  return `${scope}/${bare}`;
}

/** Whether a line ends a stamp's region: blank, a heading, a list item or another "Written against". */
function endsStamp(line: string): boolean {
  return /^\s*(?:$|#|[-*+]\s|\d+\.\s|.*written against)/i.test(line);
}
