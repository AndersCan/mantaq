/**
 * The live page of the Vite plugin: the served document, with each machine
 * that has a target running for real behind the viewer. It opens the walk the
 * link names (`?machine=&step=&focus=`) and keeps the walk since then in memory, so a
 * redraw after a save replays it on the new code and a reload starts again.
 */
import { flowOrderOf, mountFlowBoard, mountViewer, showIssues } from "@mantaq/viz/viewer";
import type { VizDocument, VizDriver, VizIssue, VizOutputRoutes } from "@mantaq/viz";
import { createDriver } from "../drive/drive.ts";
import { replaySteps } from "./replay.ts";
import { Either } from "@mantaq/utils";
import type { FuzzTarget } from "../fuzz/run.ts";
import { linkOptions } from "@mantaq/viz/page";
import { parseViz } from "@mantaq/viz";
import type { ViewerOptions } from "@mantaq/viz/viewer";

type WalkOptions = ReturnType<typeof linkOptions>;

/** Where the reader took each root's viewer since the page loaded: the machine, the walk and the path, as the viewer reports them. */
type Walked = Omit<Parameters<NonNullable<ViewerOptions["onNavigate"]>>[0], "by">;

const walked = new WeakMap<HTMLElement, Walked>();

export type LiveTargets = Readonly<Record<string, FuzzTarget["create"]>>;

/** A document holding only `machine`, so the viewer shows the machine its driver runs. */
function only(viz: VizDocument, machine: string | null): VizDocument {
  const chosen = viz.machines.find((each) => each.id === machine) ?? viz.machines[0];
  return { ...viz, machines: chosen === undefined ? [] : [chosen] };
}

/** Settings for `runWithEffects`. */
interface RealRun {
  create: FuzzTarget["create"] | undefined;
  effectMode: "held" | "real" | undefined;
  /** Name of the run the viewer opens. */
  run: string | undefined;
}

/** `viz` with the opened run cleaned the way a page that runs effects plays it: what a running effect sends is not played twice. */
function runWithEffects(viz: VizDocument, options: RealRun): VizDocument {
  const machine = viz.machines[0];
  const { create } = options;
  if (create === undefined || options.effectMode !== "real") return viz;
  const found = machine?.runs?.find((each) => each.name === options.run);
  if (machine === undefined || found === undefined) return viz;
  const replayed = replaySteps(
    { id: machine.id, create },
    { steps: found.steps, effectMode: "real" },
  );
  if (Either.isLeft(replayed)) return viz;
  const runs = (machine.runs ?? []).map((each) =>
    each === found ? { ...each, steps: replayed[1].steps } : each,
  );
  return { ...viz, machines: [{ ...machine, runs }] };
}

/**
 * The walk in the address bar, only when it names a machine of this document.
 * A link naming several machines opens the first one this document holds.
 */
function linkedWalk(viz: VizDocument): WalkOptions {
  const linked = linkOptions();
  const named = [...new Set(new URLSearchParams(location.search).getAll("machine"))];
  if (named.length < 2) {
    const own =
      linked.machine === undefined || viz.machines.some((each) => each.id === linked.machine);
    return own ? linked : {};
  }
  const held = named.find((id) => viz.machines.some((each) => each.id === id));
  return held === undefined ? {} : { ...linked, machine: held };
}

/** The walk the reader took on `root` when its machine is still in the document, else the link's. */
function ownWalk(root: HTMLElement, viz: VizDocument): WalkOptions {
  const last = walked.get(root);
  if (last === undefined || !viz.machines.some((each) => each.id === last.machine)) {
    return linkedWalk(viz);
  }
  return { ...last };
}

/** The run the page names, unless the walk it opens already holds a run or steps. */
function pageRun(run: string | undefined, walk: WalkOptions): { run?: string } {
  const walked = walk.run !== undefined || (walk.steps ?? []).length > 0;
  return run === undefined || walked ? {} : { run };
}

/** The target for `id` when the page can run it: its actor runs on the clock the page hands in (or on none that needs moving). */
function liveCreate(targets: LiveTargets, id: string): FuzzTarget["create"] | undefined {
  const target = targets[id];
  if (target === undefined) return undefined;
  const made = target();
  // An actor on a virtual clock other than the one handed in: its timers are out of the page's reach.
  const elsewhere =
    made.actor.clock !== undefined &&
    typeof Reflect.get(made.actor.clock, "advance") === "function" &&
    made.actor.clock !== made.clock;
  return elsewhere ? undefined : target;
}

function routesOf(context: { routes?: VizOutputRoutes }): { routes?: VizOutputRoutes } {
  return context.routes === undefined ? {} : { routes: context.routes };
}

/** The viewer's `screen` callback: a phone-width frame of the app's own preview page for the live state. */
function screenFrame(
  doc: Document,
  context: { path: string; id: string },
): NonNullable<ViewerOptions["screen"]> {
  return (live) => {
    const frame = doc.createElement("iframe");
    const state = JSON.stringify({
      name: live.state,

      payload: live.payload,
      context: live.context,
    });
    frame.src = `${context.path}?machine=${encodeURIComponent(context.id)}&state=${encodeURIComponent(state)}`;
    frame.title = `Screen of ${context.id}: ${live.state}`;
    frame.tabIndex = -1;
    frame.style.cssText =
      "display:block;width:min(100%,360px);height:min(640px,calc(60vh - 56px));border:0;pointer-events:none";
    return frame;
  };
}

/** What a hot-updated `virtual:mantaq/targets` module hands the page: its targets and previewed machines. */
export function takeTargets(module: Record<string, unknown>): {
  targets: LiveTargets;
  previewed: ReadonlyArray<string>;
} {
  return {
    targets: module["targets"] as LiveTargets,
    previewed: module["previewed"] as ReadonlyArray<string>,
  };
}

/** `{ screen }` for a live machine that has a preview file, else nothing. */
function screenOption(context: {
  doc: Document;
  preview: { path: string; machines: ReadonlyArray<string> } | undefined;
  id: string;
}): Pick<ViewerOptions, "screen"> {
  const { doc, preview, id } = context;
  return preview?.machines.includes(id) === true
    ? { screen: screenFrame(doc, { path: preview.path, id }) }
    : {};
}

interface MountDrivenContext {
  source: string;
  text: string;
  targets: LiveTargets;
  /** Dev server frame page and the machine ids that have a preview file; the viewer gets a Screen tab for those. */
  preview?: { path: string; machines: ReadonlyArray<string> };
  /** Where each machine's outputs go, shown on live steps. */
  routes?: VizOutputRoutes;
  /** "real": effects run, timers wait for the time buttons. Default "held": the Step tab names each waiting effect and the arrows that answer it. */
  effectMode?: "held" | "real";
  /** Open with only the diagram and a "Show controls" button. */
  diagramOnly?: boolean;
  /** The recorded run this viewer opens on when the address names none. */
  run?: string;
}

/** Pages whose reader is on the flow board, not in a machine. */
const onBoard = new WeakSet<HTMLElement>();
/** Stops each root's board redraw on width changes when the page moves on from the board. */
const unmountBoard = new WeakMap<HTMLElement, () => void>();

/** Mount the document at `text`: a flow board when it holds several machines and none is opened, else the machine. */
export function mountDriven(root: HTMLElement, context: MountDrivenContext): void {
  const parsed = parseViz(context.text);
  if (Either.isLeft(parsed)) {
    showIssues(root, { source: context.source, issues: parsed[0] });
    return;
  }
  placeOn(root, { viz: parsed[1], context });
}

/** What `placeOn` shows: the document, the page's context, and the board box to focus when it is the board. */
interface PlaceOptions {
  viz: VizDocument;
  context: MountDrivenContext;
  focusMachine?: string;
}

/** Shows the board or the machine the reader is on; `focusMachine` is the box to focus on the board. */
function placeOn(root: HTMLElement, place: PlaceOptions): void {
  unmountBoard.get(root)?.();
  unmountBoard.delete(root);
  const options = ownWalk(root, place.viz);
  const several = place.viz.machines.length > 1;
  const unopened = onBoard.has(root) || options.machine === undefined;
  if (several && unopened) {
    showBoard(root, place);
    return;
  }
  showMachine({ root, place, walk: options });
}

/** The element each root's machines are drawn in, one for every redraw: a new one per save would leave the page listening for every earlier one. */
const viewers = new WeakMap<HTMLElement, HTMLElement>();

/** The machine the walk names, with its live driver; opened from the board, its path starts at `Flow`. */
interface MachineOptions {
  root: HTMLElement;
  place: PlaceOptions;
  walk: WalkOptions;
}

function showMachine(machine: MachineOptions): void {
  const { root, place, walk: options } = machine;
  const { viz, context } = place;
  onBoard.delete(root);
  root.classList.remove("viz", "not-content");
  const chosen = only(viz, options.machine ?? null);
  const id = chosen.machines[0]?.id ?? "";
  const create = liveCreate(context.targets, id);
  const opened = options.run ?? pageRun(context.run, options).run;
  const shown = runWithEffects(chosen, { create, effectMode: context.effectMode, run: opened });
  const doc = root.ownerDocument;
  const viewer = viewers.get(root) ?? doc.createElement("div");
  viewers.set(root, viewer);
  root.replaceChildren(viewer);
  const driver = liveDriver(id, create, context.effectMode);
  mountViewer(viewer, shown, {
    ...options,
    onNavigate: ({ machine, steps, payloads, focus }) => {
      walked.set(root, { machine, steps, payloads, focus });
    },
    ...(id === "" ? {} : { machine: id }),
    ...routesOf(context),
    ...(driver === undefined ? {} : { driver }),
    ...screenOption({ doc, preview: context.preview, id }),
    ...(context.diagramOnly === true ? { diagramOnly: true } : {}),
    ...flowTrailOf({ root, place, id }),
    ...(id === viz.machines[0]?.id ? pageRun(context.run, options) : {}),
  });
}

/** The path's trail for `id` when the document has several machines: its number on the board, and `Flow` back to the board. */
interface TrailOptions {
  root: HTMLElement;
  place: PlaceOptions;
  id: string;
}

function flowTrailOf(trail: TrailOptions): Pick<ViewerOptions, "flow"> {
  const { root, place, id } = trail;
  const { viz, context } = place;
  if (viz.machines.length < 2) return {};
  const order = flowOrderOf(viz.machines, context.routes ?? {}).get(id);
  function back(): void {
    walked.delete(root);
    onBoard.add(root);
    placeOn(root, { viz, context, focusMachine: id });
  }
  return { flow: { order, back } };
}

/** The flow board of `viz`: a box opens its machine; the page remembers that and redraws it. */
function showBoard(root: HTMLElement, place: PlaceOptions): void {
  const { viz, context, focusMachine } = place;
  onBoard.add(root);
  unmountBoard.set(
    root,
    mountFlowBoard(root, {
      viz,
      ...routesOf(context),
      open: (machine) => {
        walked.set(root, { machine, steps: [], payloads: [], focus: [] });
        onBoard.delete(root);
        placeOn(root, { viz, context });
      },
      ...(focusMachine === undefined ? {} : { focusMachine }),
    }),
  );
}

/** What the server says of a failed request: its plain-text body (the dev server names the machine file there), or the status alone, as for the HTML page of a static host. */
async function failureOf(response: Response): Promise<VizIssue> {
  const status = `HTTP ${response.status}`;
  const isText = response.headers.get("content-type")?.startsWith("text/plain") === true;
  const body = isText ? await response.text() : "";
  return body === "" ? { path: "$", message: status } : { path: status, message: body };
}

/** Each root's newest load: an older one that ends later draws nothing. */
const loads = new WeakMap<HTMLElement, symbol>();

/** Fetch the document from `source` and mount it; call again to redraw, keeping the walk the reader took. */
export async function mountLiveDriven(
  root: HTMLElement,
  context: {
    source: string;
    targets: LiveTargets;
    preview?: { path: string; machines: ReadonlyArray<string> };
  },
): Promise<void> {
  const load = Symbol("load");
  loads.set(root, load);
  const response = await fetch(context.source).catch(() => null);
  const issue =
    response === null
      ? { path: "$", message: "network error" }
      : response.ok
        ? undefined
        : await failureOf(response);
  const text = issue === undefined ? await response?.text() : undefined;
  if (loads.get(root) !== load) return;
  if (issue !== undefined) showIssues(root, { source: context.source, issues: [issue] });
  else mountDriven(root, { ...context, text: text ?? "" });
}

function liveDriver(
  id: string,
  create: FuzzTarget["create"] | undefined,
  effectMode: "held" | "real" | undefined,
): VizDriver | undefined {
  return create === undefined
    ? undefined
    : createDriver({ id, create }, { effectMode: effectMode ?? "held" });
}
