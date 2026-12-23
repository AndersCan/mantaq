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
 * Checks the "Written against" lines of a skill file. A line with a version is a stamp: each
 * package it names needs the workspace's major.minor. A line without one is prose.
 */
export function checkStamps(source: string, options: StampOptions): StampCheck {
  const problems: StampCheck["problems"] = [];
  let isStamped = false;
  for (const [index, line] of source.split("\n").entries()) {
    if (!/written against/i.test(line)) continue;
    const named = [...line.matchAll(/(@mantaq\/[\w-]+)`?(?:(?:@|\s+)v?(\d+\.\d+))?/g)];
    if (!named.some(([, , version]) => version !== undefined)) continue;
    isStamped = true;
    for (const [, pkg, version] of named) {
      const actual = options.versions.get(pkg);
      if (actual === undefined) {
        problems.push({ line: index + 1, message: `${pkg} is not a published workspace package` });
      } else if (version !== actual.split(".").slice(0, 2).join(".")) {
        const stamped = version === undefined ? "has no version" : `stamped ${version}`;
        problems.push({ line: index + 1, message: `${pkg} ${stamped}, workspace has ${actual}` });
      }
    }
  }
  return { isStamped, problems };
}
