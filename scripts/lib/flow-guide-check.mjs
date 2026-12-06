/** On the machines guide, the checkout flow draws four numbered boxes; a box opens its machine under `Flow`, and `Flow` returns to the board. */
const SOURCE = "src/content/docs/checkout-flow.ts";
const ORDER = [
  ["cart", "1"],
  ["payment", "2"],
  ["packing", "3"],
  ["shipping", "4"],
];
const ARROWS = ["checkedOut", "paid", "packed"];

function boxOf(options) {
  return options.flow.locator(`g.part[data-part="${options.name}"]`);
}

export async function flowGuideFailures(options) {
  const tab = await options.browser.newPage();
  await tab.goto(`${options.origin}${options.base}guides/machines-in-an-app/`);
  const flow = tab.locator(`.mantaq-machine[data-mantaq-src="${SOURCE}"]`);
  const drawn = await flow
    .locator("g.part")
    .first()
    .waitFor({ timeout: 10_000 })
    .then(
      () => true,
      () => false,
    );
  if (!drawn) {
    await tab.close();
    return ["machines guide: the checkout flow draws no boxes"];
  }
  const orders = await Promise.all(
    ORDER.map(([name]) => boxOf({ flow, name }).getAttribute("data-order")),
  );
  const failures = ORDER.flatMap(([name, order], index) =>
    orders[index] === order
      ? []
      : [`machines guide: ${name} is numbered ${orders[index]}, not ${order}`],
  );
  const arrowCounts = await Promise.all(
    ARROWS.map((event) => flow.locator(`[data-event="${event}"]`).count()),
  );
  for (const [index, count] of arrowCounts.entries()) {
    if (count === 0) failures.push(`machines guide: no arrow labelled ${ARROWS[index]}`);
  }
  if ((await flow.locator('[data-back="true"]').count()) === 0) {
    failures.push("machines guide: no back arrow for declined");
  }

  await boxOf({ flow, name: "payment" }).click();
  const trailText = (await flow.locator(".viz-bar").textContent()) ?? "";
  if (!trailText.includes("2 payment")) {
    failures.push(`machines guide: after clicking 2 payment the trail reads "${trailText.trim()}"`);
  }
  await flow.getByRole("button", { name: "Flow" }).click();
  const back = await boxOf({ flow, name: "cart" })
    .waitFor({ timeout: 5_000 })
    .then(
      () => true,
      () => false,
    );
  if (!back) failures.push("machines guide: Flow does not return to the board");
  await tab.close();
  return failures;
}
