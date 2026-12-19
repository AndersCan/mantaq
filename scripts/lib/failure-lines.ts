/** The first line of an error's text: a Playwright timeout carries a multi-line call log after it. */
export function firstLine(error: unknown): string {
  return String(error).split("\n")[0];
}

export interface GuardedFailuresOptions {
  name: string;
  check: () => Promise<string[]>;
}

/** Runs one check; a throw becomes one failure line, so the failures collected before it still print. */
export function guardedFailures(options: GuardedFailuresOptions): Promise<string[]> {
  return options.check().catch((error: unknown) => [`${options.name}: ${firstLine(error)}`]);
}
