import { BOARD_PX_PER_UNIT, renderBoard } from "../graph.ts";
import type { VizDocument, VizOutputRoutes } from "../../schema.ts";
import { flowOfDocument } from "./flow.ts";
import { html } from "../dom.ts";
import { WATCH_NO_ORDER } from "../watch-texts/texts.ts";
import { clearCurrentViewer } from "../mount/current-viewer.ts";

/** Board width in units where the board has no size yet (not laid out). */
const BOARD_UNITS_UNMEASURED = 800;

export interface FlowBoardOptions {
  /** The document whose machines the board draws. */
  viz: VizDocument;
  /** Where each machine's outputs go; unset: no handoffs known, so no order. */
  routes?: VizOutputRoutes;
  /** Called with a machine's name when its box is clicked or activated by keyboard. */
  open: (machine: string) => void;
  /** Box to focus after mounting, e.g. the machine just left. */
  focusMachine?: string;
  /** Set when the caller cannot know the handoffs (a watch): the board says nothing about order. */
  noRoutes?: boolean;
}

/** The unmount of each root's board, so a second mount on the same root stops the first. */
const unmountOf = new WeakMap<HTMLElement, () => void>();

/**
 * Draws a flow board of every machine in `options.viz`, one box per machine, numbered in the order
 * the app hands output from one to the next. Returns the unmount, which stops the redraw on
 * width changes.
 */
export function mountFlowBoard(root: HTMLElement, options: FlowBoardOptions): () => void {
  unmountOf.get(root)?.();
  clearCurrentViewer(root);
  const doc = root.ownerDocument;
  const flow = flowOfDocument(options.viz.machines, options.routes ?? {});
  const canvas = html(doc, "div", { class: "canvas" });
  const noOrder =
    flow.handoffs.length === 0
      ? [
          html(doc, "p", { class: "muted", role: "status" }, [
            options.noRoutes === true
              ? WATCH_NO_ORDER
              : "No app code hands one machine's output to another, so these machines have no order yet.",
          ]),
        ]
      : [];
  root.replaceChildren(
    html(doc, "div", { class: "viz-bar" }, [
      html(doc, "span", { class: "viz-bar-start" }, ["Flow"]),
    ]),
    ...noOrder,
    canvas,
  );
  root.classList.add("viz", "not-content");
  let drawnUnits = 0;
  function unitsNow(): number {
    return canvas.clientWidth / BOARD_PX_PER_UNIT || BOARD_UNITS_UNMEASURED;
  }
  function draw(): void {
    drawnUnits = unitsNow();
    canvas.replaceChildren(renderBoard(doc, { flow, width: drawnUnits, open: options.open }));
  }
  draw();
  if (options.focusMachine !== undefined) {
    const name = options.focusMachine;
    const box = [...canvas.querySelectorAll<SVGGElement>("g.part")].find(
      (group) => group.getAttribute("data-part") === name,
    );
    box?.focus({ preventScroll: true });
  }
  const Observer = doc.defaultView?.ResizeObserver;
  const observer =
    Observer === undefined
      ? undefined
      : new Observer(() => {
          if (unitsNow() !== drawnUnits) draw();
        });
  observer?.observe(canvas);
  const unmount = disconnectWith(observer);
  unmountOf.set(root, unmount);
  return unmount;
}

function disconnectWith(observer: ResizeObserver | undefined): () => void {
  return function unmount(): void {
    observer?.disconnect();
  };
}
