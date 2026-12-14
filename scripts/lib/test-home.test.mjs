import { isolateTestHome } from "./test-home.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const root = "/fake-tmp/mantaq-test-home-abc";

function fakeIo(options = {}) {
  const platform = options.platform ?? "linux";
  const home = options.home ?? "/fake-home";
  const calls = [];
  return {
    calls,
    tmpdir: () => {
      calls.push(["tmpdir"]);
      return "/fake-tmp";
    },
    homedir: () => {
      calls.push(["homedir"]);
      return home;
    },
    platform: () => {
      calls.push(["platform"]);
      return platform;
    },
    mkdtemp: (prefix) => {
      calls.push(["mkdtemp", prefix]);
      return `${prefix}abc`;
    },
    mkdir: (path) => {
      calls.push(["mkdir", path]);
    },
    rm: (path) => {
      calls.push(["rm", path]);
    },
  };
}

test("a fresh env gets the four folder variables under one root and loses ZAMBIL_REPO", () => {
  const env = { PATH: "/bin", ZAMBIL_REPO: "/real/repo" };
  const io = fakeIo({ platform: "darwin" });
  isolateTestHome(env, io);
  assert.deepEqual(env, {
    PATH: "/bin",
    MANTAQ_TEST_HOME: root,
    XDG_CONFIG_HOME: `${root}/config`,
    XDG_CACHE_HOME: `${root}/cache`,
    CLAUDE_CONFIG_DIR: `${root}/claude`,
  });
  assert.deepEqual(io.calls, [
    ["platform"],
    ["tmpdir"],
    ["mkdtemp", "/fake-tmp/mantaq-test-home-"],
    ["mkdir", `${root}/config`],
    ["mkdir", `${root}/cache`],
    ["mkdir", `${root}/claude`],
  ]);
});

test("on linux with XDG_CACHE_HOME set, Playwright keeps the old cache folder", () => {
  const env = { XDG_CACHE_HOME: "/real/cache" };
  isolateTestHome(env, fakeIo());
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, "/real/cache/ms-playwright");
  assert.equal(env.XDG_CACHE_HOME, `${root}/cache`);
});

test("on linux without XDG_CACHE_HOME, Playwright uses the home cache folder", () => {
  const env = {};
  const io = fakeIo({ home: "/home/tester" });
  isolateTestHome(env, io);
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, "/home/tester/.cache/ms-playwright");
  assert.deepEqual(io.calls.slice(0, 2), [["platform"], ["homedir"]]);
});

test("an existing PLAYWRIGHT_BROWSERS_PATH is kept", () => {
  const env = { PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers" };
  isolateTestHome(env, fakeIo());
  assert.equal(env.PLAYWRIGHT_BROWSERS_PATH, "/opt/browsers");
});

test("on darwin, PLAYWRIGHT_BROWSERS_PATH is not set", () => {
  const env = { XDG_CACHE_HOME: "/real/cache" };
  isolateTestHome(env, fakeIo({ platform: "darwin" }));
  assert.equal("PLAYWRIGHT_BROWSERS_PATH" in env, false);
});

test("an env that already names a test home is left alone and makes no io calls", () => {
  const env = { MANTAQ_TEST_HOME: "/outer", XDG_CONFIG_HOME: "/outer/config", ZAMBIL_REPO: "/x" };
  const before = { ...env };
  const io = fakeIo();
  const cleanup = isolateTestHome(env, io);
  cleanup();
  assert.deepEqual(env, before);
  assert.deepEqual(io.calls, []);
});

test("cleanup removes exactly the root it created", () => {
  const env = {};
  const io = fakeIo();
  const cleanup = isolateTestHome(env, io);
  const callsBeforeCleanup = io.calls.length;
  cleanup();
  assert.deepEqual(io.calls.slice(callsBeforeCleanup), [["rm", root]]);
});
