import { canvasOf, keepCurrentInView, listenWidth } from "./mount/canvas.ts";
import type { Canvas } from "./mount/canvas.ts";
import { decodeFocus, enteredBy, focusReader, unknownFocusText } from "./mount/focus.ts";
import { drawCallbacks, drawnWhy, followedLook, pickChild, sayWhy } from "./mount/arrow-click.ts";
import { claimEscape, listenEscape } from "./mount/escape.ts";
import { listenNavigation } from "./canvas-navigation/navigate.ts";
import { currentViewerOf, setCurrentViewer } from "./mount/current-viewer.ts";
import type { CurrentViewer } from "./mount/current-viewer.ts";
import { dropGonePick, initialView, noticeCleared } from "./mount/view-state.ts";
import { eventSender, payloadSetter, stepSender } from "./mount/event-send.ts";
import type { GraphCallbacks, Selection } from "./graph.ts";
import { layoutOf, listenFullscreen } from "./mount/frame.ts";
import { liveOf, panelTabs, replaceKeepingSteps, screenOf } from "./mount/panel-tabs.ts";
import { navigated, openInitial, rewindView, watchDriver } from "./mount/walk.ts";
import type { PickedChild, ViewState } from "./mount/view-state.ts";
import type { VizDocument, VizMachine } from "../schema.ts";
import { explorePanel } from "./explore.ts";
import type { FocusMove } from "./mount/focus.ts";
import { html } from "./dom.ts";
import { WATCH_DETAILS_HINT } from "./watch-texts/texts.ts";
import { redrawStepPanel } from "./watched/redraw-step-panel.ts";
import { markDiagram } from "./mount/diagram-marks.ts";
import { realMachineOf } from "./groups/fold-groups.ts";
import { renderPanel } from "./panel.ts";
import { sendFor } from "./mount/send-details.ts";
import type { ViewerOptions } from "./mount/viewer-options.ts";

/**
 * Mount a viewer for an viz document into `root`. With a `driver` the walk runs
 * the real actor; without one the viewer draws the diagram and Details only.
 */
export function mountViewer(
  root: HTMLElement,
  viz: VizDocument,
  options: ViewerOptions = {},
): void {
  const doc = root.ownerDocument;
  const first = viz.machines.find((machine) => machine.id === options.machine) ?? viz.machines[0];
  const view = initialView(options, { events: viz.machines.flatMap((machine) => machine.events) });
  const { driver } = options;
  openInitial(view, { machine: first, driver, options });
  const tokens = (options.focus ?? []).filter((token) => token !== "");
  if (first) {
    view.focus = decodeFocus(tokens, { root: first });
    view.focusNotice = unknownFocusText(tokens, { root: first });
  }
  const redraws: Redraws = {
    redraw: () => undefined,
    canvas: { refit: () => undefined, viewport: () => undefined },
    escape: () => false,
  };
  const current: CurrentViewer = {
    refit: () => redraws.canvas.refit(),
    escape: () => redraws.escape(),
    viewport: () => redraws.canvas.viewport(),
  };
  const isFirst = setCurrentViewer(root, current);
  if (view.focus.length > 0) claimEscape(root);
  if (isFirst) {
    listenEscape(root);
    listenFullscreen(root);
    listenNavigation(root);
  }
  // A driver of an earlier mount on this root must not draw over the current one.
  watchDriver(view, {
    driver,
    redraw: (dropped) => {
      if (currentViewerOf(root) === current) redraws.redraw(dropped);
    },
  });
  function showControls(): void {
    view.diagramOnly = false;
    view.tab = "step";
    render();
    root
      .querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      ?.focus({ preventScroll: true });
  }
  function render(): void {
    root.replaceChildren();
    root.classList.add("viz", "not-content");
    if (!first) {
      root.append(html(doc, "p", { class: "empty" }, ["Document has no machines."]));
      return;
    }
    drawMachine(first, { viz, root, view, options, redraws, showControls });
  }

  render();
  // After the first draw: the width it compares with is the canvas's, not the empty root's.
  if (isFirst) listenWidth(root);
}

/** What a driver event, a width change, Escape or a link's path does, and the viewport that zoom and pan act on; the last drawn machine sets them. */
interface Redraws {
  redraw: (dropped: number) => void;
  canvas: Pick<Canvas, "refit" | "viewport">;
  escape: () => boolean;
}

interface DrawContext {
  viz: VizDocument;
  root: HTMLElement;
  view: ViewState;
  options: ViewerOptions;
  redraws: Redraws;
  showControls: () => void;
}

/**
 * Draws the canvas and the panel for `machine`, and wires every walk, pick and click to them. In a watch the
 * app's steps arrive on their own: the panel is no live region (a screen reader would read it all each time),
 * and an arrival moves neither the canvas nor the reader's place in the panel. Walking and selecting only swap
 * the panel and marks; the SVG stays put so keyboard focus survives.
 */
function drawMachine(machine: VizMachine, context: DrawContext): void {
  const { root, view, options, showControls } = context;
  const doc = root.ownerDocument;
  const { driver } = options;
  root.classList.toggle("diagram-only", view.diagramOnly);
  const panel = html(doc, "aside", { class: "panel", "aria-live": liveRegion(view) });
  const focus = focusReader(view, { root: machine });
  let shownSteps = 0;
  function refresh(): void {
    dropGonePick(view);
    const stepTab = explorePanel(doc, {
      machine,
      rewind,
      context: { declared: focus().drawn.context, own: (focus().part ?? "") === "" },
      ...liveOf(view, {
        send,
        pick: pickRow,
        routes: options.routes,
        followedLook: followedLook(view),
        newest: driver?.watched?.().length,
      }),
    });
    const details = renderPanel(doc, {
      machine: focus().drawn,
      selection: view.selection,
      select: showDetails,
      hint: detailsHint(view, { board: focus().canvas === "board" }),
      send: sendFor({ root, doc, machine, view, driver }, { sendEvent, edit }),
      why: (arrow) => drawnWhy({ machine, view, driver }, { shown: focus().drawn, id: arrow }),
    });
    const screen = screenOf(doc, { options, machine, view, driver });
    const tabs = panelTabs(doc, { view, parts: stepTab, details, screen, refresh });
    shownSteps = replaceKeepingSteps(panel, {
      tabs,
      shown: shownSteps,
      steps: view.live?.steps.length ?? 0,
    });
    if (view.diagramOnly) whyNot();
    mark();
  }
  /** Diagram only: the line under the drawing says why the selected arrow sent nothing. */
  function whyNot(): void {
    sayWhy(root, { from: { machine, view, driver }, shown: focus().drawn });
  }
  function pickRow(child: PickedChild): void {
    pickChild(child, { root, view, refresh, source: "row" });
  }
  function pickChip(child: PickedChild): void {
    pickChild(child, { root, view, refresh, source: "chip" });
  }
  function mark(): void {
    markDiagram(root, { machine, shown: focus().drawn, view, driver, pick: pickChip });
    canvas.walked();
  }
  function follow(): void {
    refresh();
    keepCurrentInView(root, { focus: focus(), view });
  }
  context.redraws.redraw = view.watched
    ? (dropped: number) => redrawStepPanel(panel, { refresh, dropped })
    : follow;
  function walked(sent?: ViewState["sent"]): void {
    view.sent = sent;
    noticeCleared(root, view);
    navigated(options, { machine, view, by: "walk" });
    follow();
  }
  const edit = payloadSetter({ options, machine, view, mark });
  const send = stepSender({ view, driver, walked });
  const sendEvent = eventSender({ machine, view, driver, send });
  function rewind(length: number): void {
    rewindView(view, { driver, length });
    walked();
  }
  function choose(selection: Selection): void {
    view.selection = selection;
    const previewed = view.tab === "screen" && selection.kind === "state";
    if (!previewed) view.tab = "details";
  }
  function showDetails(selection: Selection): void {
    choose(selection);
    refresh();
  }
  function openDetails(selection: Selection): void {
    showDetails(selection);
    if (selection.kind === "state" && panel.isConnected) {
      panel.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }
  function callbacks(): GraphCallbacks {
    const handlers = { root, shown: focus().drawn, openDetails, sendEvent };
    return drawCallbacks({ machine, view, driver }, handlers);
  }
  function moved(move: FocusMove): void {
    if (!drawsSelection(move.after.drawn, { selection: view.selection })) {
      view.selection = undefined;
    }
    navigated(options, { machine, view, by: "path" });
    const entered = enteredBy(move);
    if (entered !== undefined) options.onEnterGroup?.(entered);
  }
  const canvas = canvasOf({
    doc,
    root,
    view,
    focus,
    callbacks,
    moved,
    afterSwap: refresh,
    mark,
    choose,
    flow: options.flow,
  });
  context.redraws.canvas = canvas;
  context.redraws.escape = () => closeSelection(panel, { view, refresh }) || canvas.back();
  root.append(...layoutOf(doc, { view, showControls, graph: canvas.drawn(), panel, root }));
  canvas.framed();
  canvas.refit();
  follow();
}

/** A watched app's steps arrive on their own: a screen reader would read the whole panel each time. */
function liveRegion(view: ViewState): "off" | "polite" {
  return view.watched ? "off" : "polite";
}

interface DetailsHintOptions {
  board: boolean;
}

/** What Details say while nothing is selected; undefined: the panel's own hint. */
function detailsHint(view: ViewState, options: DetailsHintOptions): string | undefined {
  if (options.board) return "Click a machine to see its states.";
  return view.watched ? WATCH_DETAILS_HINT : undefined;
}

interface CloseSelectionOptions {
  view: ViewState;
  refresh: () => void;
}

/** Escape first closes what a selection shows: its Details while the Details tab shows, or, with only the diagram, the line under it. Focus that was in Details moves to the tab. False when none is open. */
function closeSelection(panel: HTMLElement, options: CloseSelectionOptions): boolean {
  const { view } = options;
  const tab = panel.querySelector('[data-tab-panel="details"]:not([hidden])');
  const shows = view.diagramOnly || tab !== null;
  if (!shows || view.selection === undefined) return false;
  const focused = panel.contains(panel.ownerDocument.activeElement);
  view.selection = undefined;
  options.refresh();
  if (focused) panel.querySelector<HTMLElement>('[data-tab="details"]')?.focus();
  return true;
}

interface DrawsSelectionOptions {
  selection: Selection | undefined;
}

/** True when `drawn` or the real machine it draws has the selected state or edge, so its Details still read true there. */
function drawsSelection(drawn: VizMachine, options: DrawsSelectionOptions): boolean {
  const { selection } = options;
  if (selection === undefined) return true;
  const ids = new Set<string>();
  for (const machine of [drawn, realMachineOf(drawn)]) {
    const selectable = selection.kind === "state" ? machine.states : machine.edges;
    for (const selected of selectable) ids.add(selected.id);
  }
  return ids.has(selection.id);
}
