import { processEnv } from "./lib/env.mjs";
import { isolateTestHome } from "./lib/test-home.mjs";

/**
 * For `node --import`: isolates the process environment, so child test
 * processes inherit the throwaway folders, and removes the root on exit.
 */
function main() {
  const cleanup = isolateTestHome(processEnv);
  process.on("exit", cleanup);
}

main();
