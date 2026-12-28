// Opens each Getting started page of the built docs site (apps/docs/dist) in Chromium
// and checks its diagram runs live: a current state, a moving next arrow where the
// diagram has arrows, on events a click on `eat` moves the walk to `full`, and on guards the
// blocked `eat` arrow at 0 plates is no button and its hover title says why, on timers
// `cook`, then the `overcooked` arrow (a click sends it now), brings the walk back to `hungry`.
// Then it clicks every element of every viewer on every built page that looks clickable
// (a pointer cursor or role=button), on a fresh load each, and fails when a click changes
// nothing; a dead button planted on one page must be caught, so a weakened sweep fails too.
// On the group guide it replays the walk the guide describes at a docs-column and a phone
// width: into the payment group, enter it, click arrows inside, leave it by an arrow, go
// back by the path, then reload, and the walk adds no history entry. No click needs a sideways scroll first, and
// after each step the labels of the next arrows show in the canvas. The checkout of the
// visualizer guide is walked the same way, at both widths, the back arrows included.
// The click sweep also opens the guide with a group entered, by a link, and must click the
// Move, Zoom in and Zoom out tools. On events, Zoom in and then Fit each change the percent.
// Run after the docs build: node scripts/docs-live-check.ts
import { GROUP_GUIDE, GROUP_GUIDE_ENTERED, groupWalkFailures } from "./lib/group-walk.ts";
import { VISUALIZER_GUIDE, visualizerWalkFailures } from "./lib/next-labels.ts";
import type { Browser, Tab } from "./lib/next-labels.ts";
import { clickFailures } from "./lib/viewer-sweep.ts";
import { toolbarFailures } from "./lib/toolbar-check.ts";
import { firstLine, guardedFailures } from "./lib/failure-lines.ts";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "apps/docs/dist");
const base = "/mantaq/";
const pages = [
  "getting-started/",
  "getting-started/second-state/",
  "getting-started/events/",
  "getting-started/final-states/",
  "getting-started/context/",
  "getting-started/guards/",
  "getting-started/effects/",
  "getting-started/timers/",
  "getting-started/regions/",
];
if (!existsSync(join(dist, "index.html"))) {
  console.error("docs-live-check: apps/docs/dist is missing; build the docs first");
  process.exit(1);
}

const { serve } = await import("../packages/inspect/src/site-check/check-site.ts");
const { server, origin } = await serve(dist, base);

interface Playwright {
  chromium: { launch(options: { executablePath: string | undefined }): Promise<Browser> };
}
const require = createRequire(join(root, "packages/inspect/package.json"));
const { chromium }: Playwright = require("playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const failures: string[] = [];

interface PageOptions {
  browser: Browser;
  origin: string;
  base: string;
  page: string;
  found: string[];
}

interface SpecificOptions {
  tab: Tab;
  page: string;
  found: string[];
}

/** The clicks and states only the events, guards and timers pages are checked for. */
async function pageSpecificFailures(options: SpecificOptions) {
  const { tab, page, found } = options;
  if (page === "getting-started/events/") {
    await tab.locator(".mantaq-tutorial g.edge.next").first().dispatchEvent("click");
    await tab.waitForTimeout(200);
    const after = await tab
      .locator(".mantaq-tutorial g.state.current")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-node-id")));
    if (after.join() !== "full")
      found.push(`${page}: clicking eat leaves the walk in ${String(after)}`);
  }
  if (page === "getting-started/guards/") {
    const eat = tab.locator('.mantaq-tutorial g.edge[data-edge-id="hungry-eat-full"]');
    const [role, said, controls] = await Promise.all([
      eat.getAttribute("role"),
      eat.locator(":scope > title").textContent(),
      tab.locator(".mantaq-tutorial [data-show-controls]").count(),
    ]);
    const looks = role === "button" ? "button" : "plain";
    const honest = looks === "plain" && said === "eat is blocked: plates is 0";
    if (!honest || controls === 0) {
      found.push(
        `guards: eat at 0 plates is a ${looks} arrow whose title says "${said}", not a plain arrow titled "eat is blocked: plates is 0"`,
      );
    }
  }
  if (page === "getting-started/timers/") {
    function edge(id: string) {
      return tab.locator(`.mantaq-tutorial g.edge.next[data-edge-id="${id}"]`);
    }
    const current = () =>
      tab
        .locator(".mantaq-tutorial g.state.current")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-node-id")));
    await edge("hungry-cook-cooking").dispatchEvent("click");
    await tab.waitForTimeout(200);
    await edge("cooking-overcooked-hungry").dispatchEvent("click");
    await tab.waitForTimeout(200);
    const after = await current();
    if (after.join() !== "hungry") {
      found.push(
        `timers: clicking overcooked after cook does not return the walk to hungry (current: ${String(after)})`,
      );
    }
  }
}

/** Checks one Getting started page; its failure lines go to `options.found`. */
async function pageFailures(options: PageOptions) {
  const { page, found } = options;
  const tab = await options.browser.newPage();
  const errors: string[] = [];
  tab.on("pageerror", (error) => errors.push(error.message));
  await tab.goto(`${options.origin}${options.base}${page}`);
  const graph = tab.locator(".mantaq-tutorial .graph");
  try {
    await graph.first().waitFor({ timeout: 10_000 });
    await tab.locator(".mantaq-tutorial g.state.current").first().waitFor({ timeout: 3_000 });
  } catch {
    found.push(`${page}: no current state is marked, so the diagram does not run live`);
    await tab.close();
    return;
  }
  const edges = await tab.locator(".mantaq-tutorial g.edge").count();
  const next = await tab.locator(".mantaq-tutorial g.edge.next").count();
  if (edges > 0 && next === 0) found.push(`${page}: the diagram has arrows but no next arrow`);
  await pageSpecificFailures({ tab, page, found });
  for (const error of errors) found.push(`${page}: page error: ${error}`);
  await tab.close();
}

for (const page of pages) {
  failures.push(
    ...(await guardedFailures({
      name: page,
      check: (found) => pageFailures({ browser, origin, base, page, found }),
    })),
  );
}

const pool = await browser.newPage();
const poolFailures = await pool
  .goto(`${origin}${base}sugar/pool/?machine=teamInbox&run=Four%20items%2C%20three%20workers`)
  .then(() => pool.locator(".viz g.state.current").first().waitFor({ timeout: 10_000 }))
  .then(() =>
    pool
      .locator(".viz")
      .first()
      .evaluate((viz) => {
        const canvasEl = viz.querySelector(".canvas");
        const boxEl = viz.querySelector('g[data-node-id="workWaiting"]');
        if (canvasEl === null || boxEl === null) {
          throw new TypeError("missing canvas or waiting box");
        }
        const canvas = canvasEl.getBoundingClientRect();
        const box = boxEl.getBoundingClientRect();
        return box.left >= canvas.left && box.right <= canvas.right;
      }),
  )
  .then((inside) => (inside ? [] : ["pool: the run opens with the waiting box off the canvas"]))
  .catch((error: unknown) => [`pool: the run does not open live (${firstLine(error)})`]);
failures.push(...poolFailures);
await pool.close();

/** The workersBusy ITEM_ARRIVED self-loop is clicked on its stroke, and the step panel must then show a second assignment. */
const loop = await browser.newPage();
failures.push(
  ...(await guardedFailures({
    name: "pool self-loop",
    check: async (found) => {
      await loop.goto(`${origin}${base}sugar/pool/?machine=teamInbox`);
      await loop.locator(".viz g.state.current").first().waitFor({ timeout: 10_000 });
      const label = await loop.evaluate(() => {
        const text = document.querySelector(
          '.viz g.edge[data-edge-id="allWorkersFree-team.ITEM_ARRIVED-workersBusy"] text',
        );
        if (text === null)
          throw new TypeError("the ITEM_ARRIVED label of allWorkersFree is not drawn");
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
          const path = line as SVGPathElement;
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
      console.log(
        `pool self-loop: elementFromPoint at the stroke (${stroke.x.toFixed(1)}, ${stroke.y.toFixed(1)}) is ${stroke.hitText}`,
      );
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
  })),
);
await loop.close();

failures.push(
  ...(await guardedFailures({
    name: "toolbar",
    check: async (found) => {
      found.push(...(await toolbarFailures({ browser, origin, base })));
    },
  })),
);
failures.push(
  ...(await guardedFailures({
    name: "group walk",
    check: async (found) => {
      found.push(...(await groupWalkFailures({ browser, origin, base })));
    },
  })),
);
failures.push(
  ...(await guardedFailures({
    name: "visualizer walk",
    check: async (found) => {
      found.push(...(await visualizerWalkFailures({ browser, origin, base })));
    },
  })),
);

const mustSweep = [...pages, GROUP_GUIDE, ...GROUP_GUIDE_ENTERED];
const mustClick = ["hand", "zoomIn", "zoomOut"].map((tool) => `button.viz-tool "${tool}"`);
const clicks = await clickFailures({ browser, origin, base, dist, mustSweep, mustClick }).catch(
  (error: unknown) => ({ failures: [`click sweep: ${firstLine(error)}`], summary: "" }),
);
failures.push(...clicks.failures);

await browser.close();
server.close();
if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(
  `docs-live-check: ${pages.length} Getting started pages, the pool box and the walks of /${GROUP_GUIDE} and /${VISUALIZER_GUIDE} run live`,
);
console.log(`docs-live-check: ${clicks.summary}`);
