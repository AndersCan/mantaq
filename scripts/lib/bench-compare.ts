export interface BenchSide {
  timing: Record<string, number>;
  alloc: Record<string, number>;
  /** Values that are not a measurement; each fails the gate. */
  problems?: string[];
}

export interface BenchSample {
  workload: string;
  round: string;
  /** Read from a result file, so not checked yet. */
  value: unknown;
}

interface BestOptions {
  side: string;
  kind: "timing" | "alloc";
}

export interface BestValues {
  best: Record<string, number>;
  problems: string[];
}

/** The lowest value per workload over the rounds. A value that is no measurement is a problem, not a 0. */
export function bestPerWorkload(samples: BenchSample[], options: BestOptions): BestValues {
  const best: Record<string, number> = {};
  const problems: string[] = [];
  for (const { workload, round, value } of samples) {
    const isMeasured =
      typeof value === "number" &&
      Number.isFinite(value) &&
      (options.kind === "timing" ? value > 0 : value >= 0);
    if (isMeasured) best[workload] = Math.min(best[workload] ?? Infinity, value);
    else {
      problems.push(
        `${options.side} ${workload} round ${round}: ${options.kind} is ${String(value)}, not a measurement`,
      );
    }
  }
  return { best, problems };
}

interface BenchLimits {
  maxSlowdown: number;
  maxAllocGrowth: number;
  allocSlackBytes: number;
}

export interface CompareBenchOptions {
  pr: BenchSide;
  limits: BenchLimits;
  baseRef: string;
  /** Workloads the base's own bench defines; it may be measured with the PR's list, which can lack one. */
  baseWorkloads?: string[];
}

export interface BenchComparison {
  lines: string[];
  failures: string[];
}

/** What is wrong with the measurements themselves, before any value is compared. */
function measurementFailures(base: BenchSide, options: CompareBenchOptions): string[] {
  const { pr, baseRef } = options;
  const failures: string[] = [...(base.problems ?? []), ...(pr.problems ?? [])];
  if (Object.keys(base.timing).length + Object.keys(base.alloc).length === 0) {
    failures.push(`no workloads measured on ${baseRef}`);
  }
  for (const name of options.baseWorkloads ?? []) {
    const isMeasured = name in pr.timing || name in base.timing;
    if (!isMeasured) failures.push(`${name} is missing from the PR (measured on ${baseRef})`);
  }
  return failures;
}

// A workload measured on base must also be measured on the PR; a missing one fails.
export function compareBench(base: BenchSide, options: CompareBenchOptions): BenchComparison {
  const { pr, limits, baseRef } = options;
  const lines: string[] = [];
  const failures = measurementFailures(base, options);

  for (const [name, baseMs] of Object.entries(base.timing)) {
    const label = name.padEnd(22);
    const baseNs = (baseMs * 1e6).toFixed(0).padStart(6);
    const prMs = pr.timing[name];
    if (prMs === undefined) {
      lines.push(`${label} ${baseNs}ns -> missing from PR`);
      failures.push(`${name} is missing from the PR (measured on ${baseRef})`);
      continue;
    }
    const ratio = prMs / baseMs - 1;
    const prNs = (prMs * 1e6).toFixed(0).padStart(6);
    const percent = (ratio * 100).toFixed(1).padStart(6);
    lines.push(`${label} ${baseNs}ns -> ${prNs}ns  ${percent}%`);
    if (ratio > limits.maxSlowdown) {
      const slowdown = (ratio * 100).toFixed(1);
      const limit = limits.maxSlowdown * 100;
      failures.push(`${name} is ${slowdown}% slower than ${baseRef} (limit ${limit}%)`);
    }
  }

  for (const [name, baseBytes] of Object.entries(base.alloc)) {
    const label = name.padEnd(22);
    const baseText = String(baseBytes).padStart(6);
    const prBytes = pr.alloc[name];
    if (prBytes === undefined) {
      lines.push(`${label} ${baseText}B  -> missing from PR`);
      failures.push(`${name} is missing from the PR (measured on ${baseRef})`);
      continue;
    }
    const ratio = prBytes / baseBytes - 1;
    const prText = String(prBytes).padStart(6);
    const percent = (ratio * 100).toFixed(1).padStart(6);
    lines.push(`${label} ${baseText}B  -> ${prText}B   ${percent}%`);
    const growth = prBytes - baseBytes;
    if (ratio > limits.maxAllocGrowth && growth > limits.allocSlackBytes) {
      const allocated = (ratio * 100).toFixed(1);
      const limit = limits.maxAllocGrowth * 100;
      failures.push(`${name} allocates ${allocated}% more than ${baseRef} (limit ${limit}%)`);
    }
  }

  return { lines, failures };
}
