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
 * Checks the "Written against" lines of a skill file. A stamp is a line with a version, from the
 * "Written against" line down to a blank line, heading, list item or another "Written against".
 * Each package it names needs the workspace's major.minor. A line without a version is prose.
 */
export function checkStamps(source: string, options: StampOptions): StampCheck {
  const problems: StampCheck["problems"] = [];
  let isStamped = false;
  const lines = source.split("\n");
  for (const [start, first] of lines.entries()) {
    if (!/written against/i.test(first)) continue;
    for (let index = start; index < lines.length; index++) {
      if (index > start && endsStamp(lines[index])) break;
      const named = [...lines[index].matchAll(/(@mantaq\/[\w-]+)`?(?:(?:@|:?\s*)v?(\d+\.\d+))?/g)];
      if (!named.some(([, , version]) => version !== undefined)) continue;
      isStamped = true;
      for (const [, pkg, version] of named) {
        const actual = options.versions.get(pkg);
        if (actual === undefined) {
          problems.push({
            line: index + 1,
            message: `${pkg} is not a published workspace package`,
          });
        } else if (version !== actual.split(".").slice(0, 2).join(".")) {
          const stamped = version === undefined ? "has no version" : `stamped ${version}`;
          problems.push({ line: index + 1, message: `${pkg} ${stamped}, workspace has ${actual}` });
        }
      }
    }
  }
  return { isStamped, problems };
}

/** Whether a line ends a stamp's region: blank, a heading, a list item or another "Written against". */
function endsStamp(line: string): boolean {
  return /^\s*(?:$|#|[-*+]\s|\d+\.\s|.*written against)/i.test(line);
}
