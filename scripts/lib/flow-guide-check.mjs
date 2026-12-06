/** On the design page, the checkout flow draws four numbered boxes; a box opens its machine under `Flow`, and `Flow` returns to the board. */
const SOURCE = "src/content/docs/checkout-flow.ts";
const ORDER = [
  ["cart", "1"],
  ["payment", "2"],
  ["packing", "3"],
  ["shipping", "4"],
];
const ARROWS = ["checkedOut", "paid", "packed"];
const BACK_SELECTOR = 'g.message[data-back="true"] > text';
const BACK_LABEL = "back to 1: declined";

function text(value) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function boxOf(options) {
  return options.flow.locator(`g.part[data-part="${options.name}"]`);
}

function labelOf(options) {
  return options.flow
    .locator(options.selector)
    .textContent()
    .catch(() => undefined);
}

function appeared(locator) {
  return locator.waitFor({ timeout: 5_000 }).then(
    () => true,
    () => false,
  );
}

async function checkFlow(options) {
  const { flow } = options;
  const boxes = await Promise.all(
    ORDER.map(([name]) => labelOf({ flow, selector: `g.part[data-part="${name}"] > text` })),
  );
  const boxFailures = ORDER.flatMap(([name, order], index) =>
    text(boxes[index]) === `${order} ${name}`
      ? []
      : [`design page: box ${name} reads "${text(boxes[index])}", not "${order} ${name}"`],
  );

  const labels = await Promise.all([
    ...ARROWS.map((event) =>
      labelOf({ flow, selector: `g.message[data-event="${event}"] > text` }),
    ),
    labelOf({ flow, selector: BACK_SELECTOR }),
  ]);
  const arrowFailures = ARROWS.flatMap((event, index) =>
    text(labels[index]) === event ? [] : [`design page: no arrow labelled ${event}`],
  );
  const backLabel = text(labels[ARROWS.length]);
  if (backLabel !== BACK_LABEL) {
    arrowFailures.push(`design page: back arrow reads "${backLabel}", not "${BACK_LABEL}"`);
  }

  await boxOf({ flow, name: "payment" }).click();
  const trailShown = await appeared(flow.locator(".viz-bar").filter({ hasText: "2 payment" }));
  const trail = text(await labelOf({ flow, selector: ".viz-bar-start" }));
  const trailFailures =
    trailShown && /^Flow\s*›?\s*2 payment/.test(trail)
      ? []
      : [`design page: after clicking 2 payment the trail reads "${trail}"`];

  await flow.getByRole("button", { name: "Flow" }).click();
  const returned = await appeared(boxOf({ flow, name: "cart" }));
  const returnFailures = returned ? [] : ["design page: Flow does not return to the board"];

  return [...boxFailures, ...arrowFailures, ...trailFailures, ...returnFailures];
}

async function checkTab(options) {
  await options.tab.goto(`${options.origin}${options.base}design/`);
  const flow = options.tab.locator(`.mantaq-machine[data-mantaq-src="${SOURCE}"]`);
  const drawn = await appeared(flow.locator("g.part").first());
  return drawn ? checkFlow({ flow }) : ["design page: the checkout flow draws no boxes"];
}

export async function flowGuideFailures(options) {
  const opened = await options.browser.newPage().then(
    (tab) => ({ tab }),
    (error) => ({ error }),
  );
  if (opened.error) return [`design page: could not open a tab: ${opened.error.message}`];
  const { tab } = opened;
  const failures = await checkTab({ tab, origin: options.origin, base: options.base }).catch(
    (error) => [`design page: the checkout flow check threw: ${error.message}`],
  );
  await tab.close().catch(() => {});
  return failures;
}
