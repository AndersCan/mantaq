import { processEnv } from "./lib/env.ts";
import { isolateTestHome } from "./lib/test-home.ts";

/**
 * Vitest globalSetup: isolates the environment before workers start. The
 * returned function is vitest's teardown.
 */
export function setup(): () => void {
  return isolateTestHome(processEnv);
}
