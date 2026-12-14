/**
 * Replays the walk of the group guide on the built docs, clicking each button by its
 * label, then a reload. Each button is in the canvas's view before its click, and the
 * current state and the labels of the next arrows after each step. The viewer shows
 * what the guide says, adds no history entry, and a reload opens the walk's start.
 * Half on screen, the panel does not cover the canvas.
 */
import type { Tab, WalkOptions } from "./next-labels.ts";
import { unseenLabels } from "./next-labels.ts";

/** The page of the guide, under the site's base. */
export const GROUP_GUIDE = "guides/group-states/";

/** The guide's viewer with a group entered, as a link opens it: the walk in `payment`, in `delivery`, and outside `payment`. */
export const GROUP_GUIDE_ENTERED = [
  `${GROUP_GUIDE}?machine=order&step=placeOrder&focus=%40payment`,
  `${GROUP_GUIDE}?machine=order&step=placeOrder&step=charged&focus=%40delivery`,
  `${GROUP_GUIDE}?machine=order&focus=%40payment`,
];

/** What the viewer shows after the walk leaves the payment group to packingParcel, with the path still in it. */
const OUTSIDE = {
  current: ["packingParcel"],
  path: ["order", "payment"],
  row: "",
  line: "The walk is in packingParcel, outside group payment.",
};

/** What the viewer shows back at the top, with the walk in the delivery group. */
const TOP = { current: ["@delivery"], path: [], row: "now in packingParcel", line: "" };

/** What the viewer shows on a fresh load: the walk at its start, at the top. */
const START = { current: ["reviewingOrder"], path: [], row: "", line: "" };

/** The steps of "Walk into a group and out of it", then a reload: what each does and what the viewer shows after it. */
const STEPS: Step[] = [
  {
    click: "reviewingOrder on placeOrder to group payment",
    shows: { current: ["@payment"], path: [], row: "now in chargingCard", line: "" },
  },
  {
    click: "enter group payment",
    shows: { current: ["chargingCard"], path: ["order", "payment"], row: "", line: "" },
  },
  {
    click: "chargingCard on declined to cardDeclined",
    shows: { current: ["cardDeclined"], path: ["order", "payment"], row: "", line: "" },
  },
  {
    click: "cardDeclined on retryCard to chargingCard",
    shows: { current: ["chargingCard"], path: ["order", "payment"], row: "", line: "" },
  },
  { click: "chargingCard on charged to packingParcel", shows: OUTSIDE },
  { click: "order", shows: TOP },
  { go: "reload", shows: START },
];

/** How long a step may take to show. */
const STEP_MS = 3_000;

/** How long the viewer may take to mount, as the other live checks allow. */
const MOUNT_MS = 10_000;

/** Runs in the page: whether `element` looks clickable to a reader, a pointer cursor and nothing on its way up fully transparent. */
function looksClickable(element: Element): boolean {
  const pointer = getComputedStyle(element).cursor === "pointer";
  let shown = true;
  for (
    let node: Element | Element["parentElement"] = element;
    node !== null;
    node = node.parentElement
  ) {
    if (getComputedStyle(node).opacity === "0") shown = false;
  }
  return pointer && shown;
}

/** Runs in the page: the marked nodes, the path, the row of the current group node and the line about the walk outside the group. */
function shownNow() {
  const current = [];
  for (const node of document.querySelectorAll(".viz .graph g.current[data-node-id]")) {
    current.push(node.getAttribute("data-node-id"));
  }
  const path = [];
  for (const crumb of document.querySelectorAll('.viz nav[aria-label="Path"] li')) {
    path.push(crumb.textContent?.trim() ?? "");
  }
  const row = document.querySelector(".viz .graph g.current .machine-name")?.textContent ?? "";
  const bar = document.querySelector(".viz .viz-bar")?.textContent ?? "";
  const line = /The walk is in [^.]*\./u.exec(bar)?.[0] ?? "";
  return { current, path, row, line, entries: history.length };
}

/** Runs in the page: with the top of the viewer in the middle of the window, whether the panel covers the canvas, and how many lines Full screen takes. */
function framing() {
  const viz = document.querySelector(".viz");
  if (viz === null) throw new TypeError("no .viz element");
  scrollBy({ top: viz.getBoundingClientRect().top - innerHeight / 2, behavior: "instant" });
  const canvasElement = viz.querySelector(".canvas");
  if (canvasElement === null) throw new TypeError("no .canvas element");
  const canvas = canvasElement.getBoundingClientRect();
  const panelElement = viz.querySelector(".panel");
  if (panelElement === null) throw new TypeError("no .panel element");
  const panel = panelElement.getBoundingClientRect();
  const covers = panel.top < canvas.bottom - 1 && panel.bottom > canvas.top;
  const toggle = viz.querySelector(".fullscreen-toggle");
  const range = document.createRange();
  range.selectNodeContents(toggle ?? viz);
  const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  return { panel: covers ? "covers the canvas" : "below the canvas", fullScreen: lines };
}

/** What `framing` must find. */
const FRAMED = JSON.stringify({ panel: "below the canvas", fullScreen: 1 });

/** Runs in the page: whether the reader sees `element` without scrolling the canvas it is drawn in, and not under the page's sticky header (its `scroll-padding-top`). */
function inCanvasView(element: Element): boolean {
  const canvas = element.closest(".canvas");
  if (canvas === null) return true;
  const box = canvas.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  const covered =
    Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const across = rect.left >= box.left && rect.right <= box.left + canvas.clientWidth;
  const below = rect.top >= Math.max(box.top, covered);
  return across && below && rect.bottom <= box.top + canvas.clientHeight;
}

/** Runs in the page: whether the drawing is taller than the window. */
function tallerThanWindow() {
  const graph = document.querySelector(".viz .graph");
  if (graph === null) throw new TypeError("no .graph element");
  return graph.getBoundingClientRect().height > innerHeight;
}

/** Runs in the page: whether the canvas scrolls sideways. */
function scrollsSideways() {
  const canvas = document.querySelector(".viz .canvas");
  if (canvas === null) throw new TypeError("no .canvas element");
  return canvas.scrollWidth > canvas.clientWidth;
}

/** What one step shows: the marked nodes, the path, the row of the current group node and the line about the walk outside the group. */
interface Shows {
  current: string[];
  path: string[];
  row: string;
  line: string;
}

/** One move of the walk: a click on a button's label, or a browser reload. */
type Step = ClickStep | GoStep;

/** A click on a button's label, then what the viewer shows. */
interface ClickStep {
  click: string;
  go?: undefined;
  shows: Shows;
}

/** A browser move (a reload), then what the viewer shows. */
interface GoStep {
  go: string;
  click?: undefined;
  shows: Shows;
}

/** A width the walk runs at. */
interface Screen {
  name: string;
  viewport: { width: number; height: number };
  groupFits: "fits" | "scrolls";
}

/** What `screenWalk` needs: the walk's options and the width. */
interface ScreenOptions extends WalkOptions {
  screen: Screen;
}

/** What `viewFailures` looks at after a step. */
interface ViewOptions {
  tab: Tab;
  step: Step;
  screen: Screen;
}

/** What `shownAfter` waits for. */
interface ShownOptions {
  tab: Tab;
  wanted: string;
}

/** What `takeStep` does in a tab. */
interface StepOptions {
  tab: Tab;
  step: Step;
}

/** The button `clickButton` clicks in a tab. */
interface ButtonOptions {
  tab: Tab;
  name: string;
}

/** The widths the walk runs at: a docs column, where an entered group fits the canvas, and a phone, where the viewer scrolls the canvas to the next arrow. */
const SCREENS: Screen[] = [
  { name: "docs column", viewport: { width: 1280, height: 900 }, groupFits: "fits" },
  { name: "phone", viewport: { width: 390, height: 844 }, groupFits: "scrolls" },
];

/** The first line of a Playwright failure. */
function firstLine(error: Error): string {
  return error.message.split("\n")[0];
}

/**
 * Clicks the button named `options.name` in `options.tab` where a reader would: on its
 * label when it has one. Returns `"clicked"`, or why the reader could not click it.
 */
async function clickButton(options: ButtonOptions): Promise<string> {
  const button = options.tab.getByRole("button", { name: options.name, exact: true }).first();
  const found = await button.waitFor({ timeout: STEP_MS }).then(() => "found", firstLine);
  if (found !== "found") return `no button: ${found}`;
  const label = button.locator(":scope > text");
  const target = (await label.count()) > 0 ? label.first() : button;
  const looks = await target.evaluate(looksClickable);
  if (!looks) return "it does not look clickable";
  const seen = await target.evaluate(inCanvasView);
  if (!seen) return "it is out of the canvas's view, so the reader has to scroll to it";
  return target.click({ timeout: STEP_MS }).then(() => "clicked", firstLine);
}

/** Clicks the step's button, or reloads as the browser does. Returns `"done"`, or why it could not. */
async function takeStep(options: StepOptions): Promise<string> {
  const { tab, step } = options;
  switch (step.go) {
    case undefined: {
      const clicked = await clickButton({ tab, name: step.click });
      return clicked === "clicked" ? "done" : clicked;
    }
    case "reload": {
      const reloaded = await tab.reload({ timeout: MOUNT_MS }).then(() => "done", firstLine);
      if (reloaded !== "done") return reloaded;
      const graph = tab.locator(".viz .graph g.current").first();
      return graph.waitFor({ timeout: MOUNT_MS }).then(() => "done", firstLine);
    }
    default:
      return `no such move: ${step.go}`;
  }
}

/** What `options.tab` shows once it shows `options.wanted`, or what it shows when the step's time is up. */
async function shownAfter(options: ShownOptions): Promise<string> {
  const started = performance.now();
  let shown = JSON.stringify(await options.tab.evaluate(shownNow));
  while (shown !== options.wanted && performance.now() - started < STEP_MS) {
    await options.tab.waitForTimeout(100);
    shown = JSON.stringify(await options.tab.evaluate(shownNow));
  }
  return shown;
}

/**
 * Opens the group guide on the site at `options.origin` under `options.base` in a tab
 * of `options.browser` for each screen width, and replays its walk. Returns one failure
 * line per step that could not be clicked or showed something else than the guide says.
 */
export async function groupWalkFailures(options: WalkOptions) {
  const walks = await Promise.all(SCREENS.map((screen) => screenWalk({ ...options, screen })));
  return walks.flat();
}

/** What the reader would have to scroll for after `options.step`: the current state or a next arrow's label out of the canvas's view, a machine at the top taller than the window, or an entered group wider than the canvas at a docs-column width. */
async function viewFailures(options: ViewOptions) {
  const { tab, step, screen } = options;
  const failures = await unseenLabels(tab);
  const current = tab.locator(".viz .graph g.current").first();
  if (!(await current.evaluate(inCanvasView))) {
    failures.push("the state the walk is in is out of the canvas's view");
  }
  const top = step.shows.path.length === 0;
  if (top && (await tab.evaluate(tallerThanWindow))) {
    failures.push("the machine is drawn taller than the window");
  }
  const entered = !top && screen.groupFits === "fits";
  if (entered && (await tab.evaluate(scrollsSideways))) {
    failures.push("the group drawn is wider than the canvas");
  }
  return failures;
}

/** The walk in one tab sized as `options.screen`. */
async function screenWalk(options: ScreenOptions) {
  const { screen } = options;
  const tab = await options.browser.newPage({ viewport: screen.viewport });
  const errors: string[] = [];
  tab.on("pageerror", (error) => errors.push(error.message));
  await tab.goto(`${options.origin}${options.base}${GROUP_GUIDE}`);
  await tab.locator(".viz .graph g.current").first().waitFor({ timeout: MOUNT_MS });
  const start = await tab.evaluate(() => history.length);
  const failures = [];
  const at = `${GROUP_GUIDE} at ${screen.name} width, at the start`;
  for (const said of await unseenLabels(tab)) failures.push(`${at}: ${said}`);
  for (const [index, step] of STEPS.entries()) {
    const number = index + 1;
    const where = `${GROUP_GUIDE} at ${screen.name} width, step ${number}`;
    const done = step.go === undefined ? step.click : `browser ${step.go}`;
    const moved = await takeStep({ tab, step });
    if (moved !== "done") {
      failures.push(`${where}: cannot do "${done}": ${moved}`);
      break;
    }
    const wanted = JSON.stringify({ ...step.shows, entries: start });
    const shown = await shownAfter({ tab, wanted });
    if (shown !== wanted) {
      failures.push(`${where}: after "${done}" the viewer shows ${shown}, not ${wanted}`);
      break;
    }
    const unseen = await viewFailures({ tab, step, screen });
    for (const said of unseen) failures.push(`${where}: ${said}`);
    if (step.shows !== OUTSIDE) continue;
    const framed = JSON.stringify(await tab.evaluate(framing));
    if (framed !== FRAMED) {
      failures.push(`${where}: half on screen it shows ${framed}, not ${FRAMED}`);
    }
  }
  for (const error of errors) failures.push(`${GROUP_GUIDE}: page error: ${error}`);
  await tab.close();
  return failures;
}
