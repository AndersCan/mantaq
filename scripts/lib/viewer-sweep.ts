/**
 * Clicks every element of every viewer on the built docs pages that looks clickable
 * (a `pointer` cursor or role=button), each in a fresh tab, and reports the clicks
 * that changed nothing on the page (no text, mark, panel or URL moved) or threw.
 */
import { join, relative, sep } from "node:path";
import { OUTLINE_ONLY, SHOWN_ATTRIBUTES } from "../../packages/inspect/src/affordance/shown.ts";
import { readdirSync, readFileSync } from "node:fs";
import type { Browser, Tab } from "./next-labels.ts";

/** How long a click may take to show, for an effect or a redraw on the next frame. */
const SETTLE_MS = 100;

/** A viewer the page mounted; the design page's static samples of its parts have no canvas. */
const VIEWER = ".viz:has(.canvas)";

/** What `inPage` needs to read the page as the reader sees it. */
const SIGHT = {
  action: "sight",
  viewer: VIEWER,
  shown: SHOWN_ATTRIBUTES,
  outlineOnly: OUTLINE_ONLY,
};

/** Time after a change shows, for a late page error (a console error or broken state) to land before the check reads the page. */
const TAIL_MS = 50;

/** Tabs open at the same time. */
const TABS = 12;

/** Where the built pages are, and which one to count. */
interface HostsOptions {
  dist: string;
  page: string;
}

/** How many viewers the built HTML of `options.page` holds: one `data-mantaq-viz` host each. */
function viewerHosts(options: HostsOptions): number {
  const html = readFileSync(join(options.dist, options.page, "index.html"), "utf8");
  return html.split("data-mantaq-viz").length - 1;
}

/** Every built page, as a path under the site's base: `getting-started/events/`. */
function builtPages(dist: string): string[] {
  const pages: string[] = [];
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name !== "index.html") continue;
    const folder = relative(dist, entry.parentPath).split(sep).join("/");
    pages.push(folder === "" ? "" : `${folder}/`);
  }
  return pages.sort();
}

/** What `inPage` is asked: `action` and the fields that action reads. */
interface InPageOptions {
  action: string;
  viewer: string;
  index?: number;
  shown?: string[];
  outlineOnly?: string;
}

/** One attribute of one element, as `inPage` reads it for the sight. */
interface ShownValueOptions {
  element: Element;
  name: string;
}

/** What `inPage` answers: the field of the action that was asked. */
interface InPageResult {
  count?: number;
  sight?: string;
  name?: string;
}

/**
 * Runs in the page, so it uses nothing from this module. `count` counts what looks
 * clickable inside the viewers, `click` clicks the one at `index` and names it, and
 * `sight` is the page as the reader sees it, with the URL.
 */
function inPage(options: InPageOptions): InPageResult {
  const shown = options.shown ?? [];
  function looksClickable(element: Element): boolean {
    const off = element.closest('[disabled], [aria-disabled="true"]') !== null;
    const unseen = off || element.getClientRects().length === 0;
    if (unseen) return false;
    if (element.getAttribute("role") === "button") return true;
    const pointer = getComputedStyle(element).cursor === "pointer";
    const parent = element.parentElement;
    const inherited = parent !== null && getComputedStyle(parent).cursor === "pointer";
    return pointer && !inherited;
  }
  function targets(): Element[] {
    const found: Element[] = [];
    for (const viewer of document.querySelectorAll(options.viewer)) {
      for (const element of viewer.querySelectorAll("*")) {
        if (looksClickable(element)) found.push(element);
      }
    }
    return found;
  }
  function nameOf(element: Element): string {
    const viewers = [...document.querySelectorAll(options.viewer)];
    const viewer = viewers.findIndex((each) => each.contains(element)) + 1;
    const id =
      element.getAttribute("data-edge-id") ??
      element.getAttribute("data-node-id") ??
      element.getAttribute("data-tab") ??
      element.getAttribute("data-part") ??
      element.getAttribute("data-viz-tool") ??
      (element.textContent ?? "").trim().slice(0, 40);
    const tag = element.tagName.toLowerCase();
    const classes = (element.getAttribute("class") ?? "").trim().split(/\s+/).join(".");
    const selector = classes === "" ? tag : `${tag}.${classes}`;
    return `viewer ${viewer}: ${selector} "${id}"`;
  }
  function shownValue(attribute: ShownValueOptions): ReturnType<Element["getAttribute"]> {
    const { element, name } = attribute;
    const shownNow = element.getAttribute(name);
    const outlineOnly =
      name === "class" && options.outlineOnly !== undefined && element.matches(options.outlineOnly);
    if (shownNow === null || !outlineOnly) return shownNow;
    return shownNow.replace(/\bselected\b/u, "").trim();
  }
  function sight(): string {
    const parts: string[] = [location.href];
    for (const element of document.body.querySelectorAll("*")) {
      parts.push(`<${element.tagName}`);
      for (const name of shown) {
        const attribute = shownValue({ element, name });
        if (attribute !== null) parts.push(` ${name}="${attribute}"`);
      }
      for (const node of element.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) parts.push(node.textContent ?? "");
      }
    }
    return parts.join("");
  }
  switch (options.action) {
    case "count":
      return { count: targets().length };
    case "sight":
      return { sight: sight() };
    case "click": {
      const element = options.index === undefined ? undefined : targets()[options.index];
      if (element === undefined) return { name: undefined };
      const name = nameOf(element);
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      return { name };
    }
    default:
      return {};
  }
}

/** What one page check needs: the browser, the site, the page, and the viewers to wait for. */
interface PageOptions {
  browser: Browser;
  origin: string;
  base: string;
  page: string;
  viewers?: number;
  plant?: (tab: Tab) => Promise<void>;
}

/** What a click on one element needs: the page check's options and the element's index. */
interface ClickOptions extends PageOptions {
  index: number;
}

/** A page's viewer count, and how many elements in them look clickable. */
interface CountResult {
  page: string;
  viewers: number;
  count: number | undefined;
}

/** A click: whether it happened, what was clicked, and the problems it showed. */
interface ClickResult {
  clicked: boolean;
  name?: string;
  problems: string[];
}

/** Opens `page` in a fresh tab, waits for its `viewers` (all of them, or none when unknown), and plants the dead elements. The tab collects its page errors in `errors`. */
async function openPage(options: PageOptions): Promise<{ tab: Tab; errors: string[] }> {
  const tab = await options.browser.newPage();
  const errors: string[] = [];
  tab.on("pageerror", (error) => errors.push(error.message));
  const url = `${options.origin}${options.base}${options.page}`;
  const known = options.viewers !== undefined;
  await tab.goto(url, { waitUntil: known ? "load" : "networkidle" });
  if (options.viewers !== undefined) {
    await tab.waitForFunction(
      (wanted) => document.querySelectorAll(wanted.viewer).length >= wanted.viewers,
      { viewer: VIEWER, viewers: options.viewers },
    );
  }
  await tab.waitForTimeout(SETTLE_MS);
  if ((await tab.locator(VIEWER).count()) > 0) await options.plant?.(tab);
  return { tab, errors };
}

/** How many viewers `page` has and how many elements in them look clickable. */
async function countOn(options: PageOptions): Promise<CountResult> {
  const { tab } = await openPage(options);
  const viewers = await tab.locator(VIEWER).count();
  const counted = { action: "count", viewer: VIEWER };
  const { count } = viewers === 0 ? { count: 0 } : await tab.evaluate(inPage, counted);
  await tab.close();
  return { page: options.page, viewers, count };
}

/** The page's sight once it differs from `before`, or the sight at the end of SETTLE_MS: a click that shows at once returns at once. */
async function sightAfterChange(options: {
  tab: Tab;
  before: string | undefined;
}): Promise<InPageResult> {
  const deadline = Date.now() + SETTLE_MS;
  let after = await options.tab.evaluate(inPage, SIGHT);
  while (after.sight === options.before && Date.now() < deadline) {
    await options.tab.waitForTimeout(10);
    after = await options.tab.evaluate(inPage, SIGHT);
  }
  if (after.sight !== options.before) {
    await options.tab.waitForTimeout(TAIL_MS);
    after = await options.tab.evaluate(inPage, SIGHT);
  }
  return after;
}

/** Clicks the element at `index` on a fresh load of `page`: a problem when the page did not change, or when the click threw. */
async function clickOn(options: ClickOptions): Promise<ClickResult> {
  const { tab, errors } = await openPage(options);
  const loaded = errors.length;
  const before = await tab.evaluate(inPage, SIGHT);
  const clicked = { action: "click", index: options.index, viewer: VIEWER };
  const { name } = await tab.evaluate(inPage, clicked);
  const after = await sightAfterChange({ tab, before: before.sight });
  await tab.close();
  const where = `/${options.page} ${name}`;
  if (name === undefined) {
    return {
      clicked: false,
      problems: [`/${options.page} element ${options.index} is gone on a fresh load`],
    };
  }
  const problems: string[] = [];
  for (const error of errors.slice(loaded)) problems.push(`${where} throws: ${error}`);
  if (before.sight === after.sight) problems.push(`${where} changes nothing`);
  return { clicked: true, name, problems };
}

/** What a sweep of `pages` needs: the browser, the site, and the pages to click in. */
interface SweepOptions {
  browser: Browser;
  origin: string;
  base: string;
  pages: string[];
  plant?: (tab: Tab) => Promise<void>;
}

/** What a sweep found: the pages and viewers it swept, the clicks, the problems, and the element names. */
interface SweepReport {
  pages: string[];
  viewers: number;
  viewersOn: Record<string, number>;
  clicks: number;
  problems: string[];
  names: Set<string>;
}

/** What the checks are given: the browser, the built site and the pages that must be swept. */
interface ClickFailuresOptions {
  browser: Browser;
  origin: string;
  base: string;
  dist: string;
  mustSweep: string[];
  mustClick?: string[];
}

/** The failures of the sweep, and a one-line summary of what it covered. */
interface ClickFailuresResult {
  failures: string[];
  summary: string;
}

/** Runs `tasks` (functions that return a promise), `TABS` at a time. */
async function inBatches<Item>(tasks: Array<() => Promise<Item>>): Promise<Item[]> {
  const results: Item[] = [];
  const batches: Array<Array<() => Promise<Item>>> = [];
  for (let start = 0; start < tasks.length; start += TABS) {
    batches.push(tasks.slice(start, start + TABS));
  }
  for (const batch of batches) results.push(...(await Promise.all(batch.map((task) => task()))));
  return results;
}

/**
 * Sweeps `options.pages` of the site at `options.origin` under `options.base`, in
 * Chromium tabs of `options.browser`.
 * `options.plant` runs on each fresh load before the click, so a check can prove
 * that a dead element is caught.
 */
async function sweepViewers(options: SweepOptions): Promise<SweepReport> {
  const counted = await inBatches(options.pages.map((page) => () => countOn({ ...options, page })));
  const problems: string[] = [];
  const swept: string[] = [];
  const report: SweepReport = {
    pages: swept,
    viewers: 0,
    viewersOn: {},
    clicks: 0,
    problems,
    names: new Set(),
  };
  const clicks: Array<() => Promise<ClickResult>> = [];
  for (const { page, viewers, count } of counted) {
    if (viewers === 0) continue;
    swept.push(`/${page}`);
    report.viewersOn[page] = viewers;
    report.viewers += viewers;
    for (let index = 0; index < (count ?? 0); index += 1) {
      clicks.push(() => clickOn({ ...options, page, index, viewers }));
    }
  }
  for (const click of await inBatches(clicks)) {
    if (click.clicked) report.clicks += 1;
    if (click.name !== undefined) report.names.add(click.name.replace(/^viewer \d+: /u, ""));
    problems.push(...click.problems);
  }
  problems.sort((left, right) => left.localeCompare(right));
  return report;
}

/** Dead elements in the first viewer of a page, one per way to look clickable, and one whose click throws: the sweep must report each. */
async function plantDeadElements(tab: Tab): Promise<void> {
  await tab.evaluate(() => {
    const canvas = document.querySelector(".viz .canvas");
    const button = document.createElement("span");
    button.setAttribute("role", "button");
    button.textContent = "planted button";
    const pointer = document.createElement("span");
    pointer.style.cursor = "pointer";
    pointer.textContent = "planted pointer";
    const throwing = document.createElement("span");
    throwing.setAttribute("role", "button");
    throwing.textContent = "planted throw";
    throwing.addEventListener("click", () => reportError(new Error("planted")));
    canvas?.prepend(button, pointer, throwing);
  });
}

/** The page the planted dead elements go on. */
const PLANTED_PAGE = "getting-started/events/";

/** What the reader of a failure does about it. */
const FIX = "make it plain, or make the click do something (AGENTS.md, Docs and viz UI blocks)";

/**
 * Sweeps every built page, then plants dead elements on one: a sweep that misses one is
 * too weak. Each page of `options.mustSweep` (a query makes its own page) needs a clicked
 * viewer; each name in `options.mustClick` needs a click. Returns failures and a summary.
 */
export async function clickFailures(options: ClickFailuresOptions): Promise<ClickFailuresResult> {
  const site = { browser: options.browser, origin: options.origin, base: options.base };
  const links = options.mustSweep.filter((page) => page.includes("?"));
  const swept = await sweepViewers({ ...site, pages: [...builtPages(options.dist), ...links] });
  const failures = [];
  for (const problem of swept.problems) failures.push(`docs-live-check: ${problem}: ${FIX}`);
  const planted = await sweepViewers({ ...site, pages: [PLANTED_PAGE], plant: plantDeadElements });
  const caught = [
    { name: "planted button", says: '"planted button" changes nothing' },
    { name: "planted pointer", says: '"planted pointer" changes nothing' },
    { name: "planted throw", says: '"planted throw" throws: planted' },
  ];
  for (const { name, says } of caught) {
    if (!planted.problems.some((problem) => problem.includes(says))) {
      failures.push(`docs-live-check: the click sweep missed a ${name} on ${PLANTED_PAGE}`);
    }
  }
  for (const page of builtPages(options.dist)) {
    const hosts = viewerHosts({ dist: options.dist, page });
    const mounted = swept.viewersOn[page] ?? 0;
    if (mounted < hosts) {
      failures.push(
        `docs-live-check: /${page} has ${hosts} viewers but the sweep found ${mounted} mounted`,
      );
    }
  }
  for (const page of options.mustSweep) {
    if (!swept.pages.includes(`/${page}`)) {
      failures.push(`docs-live-check: the click sweep found no viewer on /${page}`);
    }
  }
  for (const name of options.mustClick ?? []) {
    if (swept.names.has(name)) continue;
    failures.push(`docs-live-check: the click sweep never clicked ${name}`);
  }
  const sweptPages = swept.pages.join(", ");
  const summary = `${swept.clicks} clicks on ${swept.viewers} viewers on ${swept.pages.length} pages each change the page: ${sweptPages}`;
  return { failures, summary };
}
