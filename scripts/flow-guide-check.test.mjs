import assert from "node:assert/strict";
import { flowGuideFailures } from "./lib/flow-guide-check.mjs";
import { test } from "node:test";

function box(name) {
  return `g.part[data-part="${name}"]`;
}

function arrow(event) {
  return `g.message[data-event="${event}"] > text`;
}

/**
 * A checkout drawn as the guide says. Each key is a selector the check reads;
 * `shown[key] === false` makes that wait time out.
 */
const HAPPY = {
  text: {
    [`${box("cart")} > text`]: "1 cart",
    [`${box("payment")} > text`]: "2 payment",
    [`${box("packing")} > text`]: "3 packing",
    [`${box("shipping")} > text`]: "4 shipping",
    [arrow("checkedOut")]: "checkedOut",
    [arrow("paid")]: "paid",
    [arrow("packed")]: "packed",
    'g.message[data-back="true"] > text': "back to 1: declined",
    ".viz-bar-start": "Flow › 2 payment",
  },
  shown: {},
};

function fakeBrowser(overrides) {
  const spec = {
    ...HAPPY,
    ...overrides,
    text: { ...HAPPY.text, ...overrides.text },
  };
  const tab = {
    goto() {
      return spec.gotoError ? Promise.reject(spec.gotoError) : Promise.resolve();
    },
    locator: (key) => locatorFor(key),
    close() {
      return spec.closeError ? Promise.reject(spec.closeError) : Promise.resolve();
    },
  };
  function locatorFor(key) {
    return {
      first: () => locatorFor(key),
      locator: (selector) => locatorFor(selector),
      filter: (options) => locatorFor(`${key}|${options.hasText}`),
      getByRole: () => locatorFor("role:Flow"),
      waitFor() {
        return spec.shown[key] === false ? Promise.reject(new Error("timeout")) : Promise.resolve();
      },
      textContent() {
        return spec.throwOn === key
          ? Promise.reject(new Error("detached"))
          : Promise.resolve(spec.text[key]);
      },
      click: () => Promise.resolve(),
    };
  }
  return { newPage: () => Promise.resolve(tab) };
}

function run(overrides) {
  return flowGuideFailures({
    browser: fakeBrowser(overrides),
    origin: "http://localhost",
    base: "/",
  });
}

test("a checkout that matches the guide has no failures", async () => {
  assert.deepEqual(await run({ text: {}, shown: {} }), []);
});

test("a box with the wrong number or name is reported", async () => {
  const failures = await run({
    text: { [`${box("packing")} > text`]: "packing" },
    shown: {},
  });
  assert.deepEqual(failures, ['design page: box packing reads "packing", not "3 packing"']);
});

test("an arrow must be labelled with its event exactly", async () => {
  const wrong = await run({ text: { [arrow("paid")]: "paidLater" }, shown: {} });
  assert.deepEqual(wrong, ["design page: no arrow labelled paid"]);
  const empty = await run({ text: { [arrow("packed")]: "" }, shown: {} });
  assert.deepEqual(empty, ["design page: no arrow labelled packed"]);
});

test("the back arrow must read the declined label", async () => {
  const failures = await run({
    text: { 'g.message[data-back="true"] > text': "back to 2" },
    shown: {},
  });
  assert.deepEqual(failures, [
    'design page: back arrow reads "back to 2", not "back to 1: declined"',
  ]);
});

test("clicking 2 payment must show its trail", async () => {
  const wrongTrail = await run({ text: { ".viz-bar-start": "2 payment" }, shown: {} });
  assert.deepEqual(wrongTrail, [
    'design page: after clicking 2 payment the trail reads "2 payment"',
  ]);
  const noBar = await run({ text: {}, shown: { ".viz-bar|2 payment": false } });
  assert.deepEqual(noBar, [
    'design page: after clicking 2 payment the trail reads "Flow › 2 payment"',
  ]);
});

test("Flow must return to the board", async () => {
  const failures = await run({ text: {}, shown: { [box("cart")]: false } });
  assert.deepEqual(failures, ["design page: Flow does not return to the board"]);
});

test("a page with no boxes is reported", async () => {
  const failures = await run({ text: {}, shown: { "g.part": false } });
  assert.deepEqual(failures, ["design page: the checkout flow draws no boxes"]);
});

test("a box whose text cannot be read is a failure, not a throw", async () => {
  const failures = await run({ text: {}, shown: {}, throwOn: `${box("cart")} > text` });
  assert.deepEqual(failures, ['design page: box cart reads "", not "1 cart"']);
});

test("a check that throws becomes one failure", async () => {
  const failures = await run({ text: {}, shown: {}, gotoError: new Error("net::ERR_ABORTED") });
  assert.deepEqual(failures, ["design page: the checkout flow check threw: net::ERR_ABORTED"]);
});

test("a tab that cannot open becomes one failure, not a throw", async () => {
  const browser = { newPage: () => Promise.reject(new Error("browser closed")) };
  const failures = await flowGuideFailures({ browser, origin: "http://localhost", base: "/" });
  assert.deepEqual(failures, ["design page: could not open a tab: browser closed"]);
});

test("a tab that fails to close keeps the failures of the check", async () => {
  const failures = await run({
    text: { [arrow("paid")]: "" },
    shown: {},
    closeError: new Error("target closed"),
  });
  assert.deepEqual(failures, ["design page: no arrow labelled paid"]);
});
