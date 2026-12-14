import { processEnv } from "./lib/env.ts";
import { isolateTestHome } from "./lib/test-home.ts";

/**
 * For `node --import`: isolates the process environment, so child test
 * processes inherit the throwaway folders, and removes the root on exit.
 */
function main(): void {
  const cleanup = isolateTestHome(processEnv);
  process.on("exit", cleanup);
}

main();
