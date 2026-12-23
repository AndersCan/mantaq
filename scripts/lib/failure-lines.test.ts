import { visualizerWalkFailures, type Browser, type Tab } from "./next-labels.ts";
import { firstLine, guardedFailures } from "./failure-lines.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

void test("the first line of a multi-line error is the only text kept", () => {
  const error = new Error("locator.waitFor: Timeout 10000ms exceeded.\nCall log:\n  - waiting");
  assert.equal(firstLine(error), "Error: locator.waitFor: Timeout 10000ms exceeded.");
});

void test("a check that throws becomes one failure line", async () => {
  const lines = await guardedFailures({
    name: "toolbar",
    check: () => Promise.reject(new Error("waiting for locator\nCall log:\n  - waiting")),
  });
  assert.deepEqual(lines, ["toolbar: Error: waiting for locator"]);
});

void test("a check that passes keeps the failure lines it adds", async () => {
  const lines = await guardedFailures({
    name: "walk",
    check: async (found) => {
      found.push("walk: the arrow is missing");
    },
  });
  assert.deepEqual(lines, ["walk: the arrow is missing"]);
});

void test("a check that adds a line and then throws keeps that line and adds one for the throw", async () => {
  const lines = await guardedFailures({
    name: "toolbar",
    check: async (found) => {
      found.push("pool: the run does not open live");
      throw new Error("boom\ndetails");
    },
  });
  assert.deepEqual(lines, ["pool: the run does not open live", "toolbar: Error: boom"]);
});

/** A tab whose arrows are out of view, whose first click fails, and whose phone width cannot open. */
function fakeBrowser(): Browser {
  const chain = {
    first: () => chain,
    locator: () => chain,
    waitFor: async () => {},
    click: async () => {
      throw new Error("element is detached\nCall log:\n  - waiting");
    },
  };
  const tab = {
    on: () => {},
    goto: async () => {},
    locator: () => chain,
    getByRole: () => chain,
    evaluate: async () => ["arrow A"],
    close: async () => {},
  };
  return {
    newPage: async (options) => {
      if (options?.viewport.width === 390) throw new Error("no page\nCall log:\n  - opening");
      return tab as unknown as Tab;
    },
    close: async () => {},
  };
}

void test("a width that throws keeps the lines of the other width and adds one for the throw", async () => {
  const lines = await visualizerWalkFailures({
    browser: fakeBrowser(),
    origin: "http://localhost",
    base: "/mantaq/",
  });
  assert.deepEqual(lines, [
    "guides/visualizer/ at docs column width, at the start: next arrows out of the canvas's view: arrow A",
    'guides/visualizer/ at docs column width, step 1: cannot click "basicInfo on submitBasicInfo to shippingAddress": element is detached',
    "guides/visualizer/ at phone width: Error: no page",
  ]);
});
