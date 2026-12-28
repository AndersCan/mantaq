/**
 * The workersBusy ITEM_ARRIVED self-loop of the team inbox pool must answer a click on its
 * stroke: a second assignment to w2 shows in the step panel. The check runs in a fresh page.
 */

import { guardedFailures } from "./failure-lines.ts";
import type { WalkOptions } from "./next-labels.ts";

/** Clicks the self-loop on its stroke and returns one failure line when no second assignment shows. */
export async function poolLoopFailures(options: WalkOptions): Promise<string[]> {
  const { browser, origin, base } = options;
  const loop = await browser.newPage();
  try {
    return await guardedFailures({
      name: "pool self-loop",
      check: async (found) => {
        await loop.goto(`${origin}${base}sugar/pool/?machine=teamInbox`);
        await loop.locator(".viz g.state.current").first().waitFor({ timeout: 10_000 });
        const label = await loop.evaluate(() => {
          const text = document.querySelector(
            '.viz g.edge[data-edge-id="allWorkersFree-team.ITEM_ARRIVED-workersBusy"] text',
          );
          if (text === null) {
            throw new TypeError("the ITEM_ARRIVED label of allWorkersFree is not drawn");
          }
          text.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
          const box = text.getBoundingClientRect();
          return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        });
        await loop.mouse.click(label.x, label.y);
        await loop.waitForTimeout(200);
        const stroke = await loop
          .locator('.viz g.edge[data-edge-id="workersBusy-team.ITEM_ARRIVED-workersBusy"] path.hit')
          .first()
          .evaluate((line) => {
            if (!(line instanceof SVGPathElement)) {
              throw new TypeError("the self-loop is not a path");
            }
            const path = line;
            path.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
            const matrix = path.getScreenCTM();
            if (matrix === null) throw new TypeError("the self-loop has no screen matrix");
            const mid = path.getPointAtLength(path.getTotalLength() / 2);
            const screen = new DOMPoint(mid.x, mid.y).matrixTransform(matrix);
            const hit = document.elementFromPoint(screen.x, screen.y);
            const edge = hit?.closest("g.edge")?.getAttribute("data-edge-id") ?? "none";
            const hitText =
              hit === null
                ? "nothing"
                : `<${hit.tagName} class="${hit.getAttribute("class") ?? ""}"> in edge ${edge}`;
            return { x: screen.x, y: screen.y, hitText };
          });
        await loop.mouse.click(stroke.x, stroke.y);
        await loop.waitForTimeout(300);
        const rows = await loop
          .locator(".viz [data-step]")
          .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ""));
        const newest = rows.at(-1) ?? "";
        if (rows.length < 2 || !newest.includes("w2")) {
          found.push(
            `pool: clicking the workersBusy ITEM_ARRIVED self-loop on its stroke adds no second assignment (steps: ${JSON.stringify(rows)}; elementFromPoint: ${stroke.hitText})`,
          );
        }
      },
    });
  } finally {
    await loop.close();
  }
}
