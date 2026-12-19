export interface BenchSide {
  timing: Record<string, number>;
  alloc: Record<string, number>;
}

export interface BenchLimits {
  maxSlowdown: number;
  maxAllocGrowth: number;
  allocSlackBytes: number;
}

export interface CompareBenchOptions {
  pr: BenchSide;
  limits: BenchLimits;
  baseRef: string;
}

export interface BenchComparison {
  lines: string[];
  failures: string[];
}

// A workload measured on base must also be measured on the PR; a missing one fails.
export function compareBench(base: BenchSide, options: CompareBenchOptions): BenchComparison {
  const { pr, limits, baseRef } = options;
  const lines: string[] = [];
  const failures: string[] = [];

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
