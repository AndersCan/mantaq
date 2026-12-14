import { isolateTestHome } from "./test-home.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const root = "/fake-tmp/mantaq-test-home-abc";

function fakeIo() {
  const calls = [];
  return {
    calls,
    tmpdir: () => {
      calls.push(["tmpdir"]);
      return "/fake-tmp";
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
  const io = fakeIo();
  isolateTestHome(env, io);
  assert.deepEqual(env, {
    PATH: "/bin",
    MANTAQ_TEST_HOME: root,
    XDG_CONFIG_HOME: `${root}/config`,
    XDG_CACHE_HOME: `${root}/cache`,
    CLAUDE_CONFIG_DIR: `${root}/claude`,
  });
  assert.deepEqual(io.calls, [
    ["tmpdir"],
    ["mkdtemp", "/fake-tmp/mantaq-test-home-"],
    ["mkdir", `${root}/config`],
    ["mkdir", `${root}/cache`],
    ["mkdir", `${root}/claude`],
  ]);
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
