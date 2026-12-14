import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * @typedef {{
 *   tmpdir: () => string,
 *   mkdtemp: (prefix: string) => string,
 *   mkdir: (path: string) => void,
 *   rm: (path: string) => void,
 * }} TestHomeIo
 */

/**
 * The real filesystem handlers. Only this object touches the disk; the
 * isolation logic takes it as a parameter so tests can pass a fake.
 * @type {TestHomeIo}
 */
export const unsafeTestHomeIo = {
  tmpdir,
  mkdtemp: (prefix) => mkdtempSync(prefix),
  mkdir: (path) => {
    mkdirSync(path, { recursive: true });
  },
  rm: (path) => {
    rmSync(path, { recursive: true, force: true });
  },
};

/**
 * Points config and cache folders at a throwaway root, so no test can read or
 * rewrite the machine's real ~/.config or ~/.claude. A nested run that already
 * has a root reuses it, so its cleanup must not remove the parent's folder.
 * @param {Record<string, string | undefined>} env the environment to mutate
 * @param {TestHomeIo} [io] filesystem handlers
 * @returns {() => void} removes the root this call created, if any
 */
export function isolateTestHome(env, io = unsafeTestHomeIo) {
  if (env.MANTAQ_TEST_HOME) {
    return noop;
  }
  const root = io.mkdtemp(join(io.tmpdir(), "mantaq-test-home-"));
  for (const folder of ["config", "cache", "claude"]) {
    io.mkdir(join(root, folder));
  }
  env.MANTAQ_TEST_HOME = root;
  env.XDG_CONFIG_HOME = join(root, "config");
  env.XDG_CACHE_HOME = join(root, "cache");
  env.CLAUDE_CONFIG_DIR = join(root, "claude");
  delete env.ZAMBIL_REPO;
  return function cleanup() {
    io.rm(root);
  };
}

function noop() {}
