/** The first line of an error's text: a Playwright timeout carries a multi-line call log after it. */
export function firstLine(error: unknown): string {
  return String(error).split("\n")[0];
}

export interface GuardedFailuresOptions {
  name: string;
  check: (found: string[]) => Promise<void>;
}

/**
 * Runs one check, which adds its failure lines to the array it is given. A throw adds one
 * line after those, so the failures collected before it still print. Returns the array.
 */
export async function guardedFailures(options: GuardedFailuresOptions): Promise<string[]> {
  const found: string[] = [];
  try {
    await options.check(found);
  } catch (error) {
    found.push(`${options.name}: ${firstLine(error)}`);
  }
  return found;
}
