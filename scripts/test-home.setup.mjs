import { processEnv } from "./lib/env.mjs";
import { isolateTestHome } from "./lib/test-home.mjs";

/**
 * Vitest globalSetup: isolates the environment before workers start. The
 * returned function is vitest's teardown.
 */
export function setup() {
  return isolateTestHome(processEnv);
}
