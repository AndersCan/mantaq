// @vitest-environment happy-dom
import { beforeEach, expect, test } from "vite-plus/test";
import { redrawStepPanel } from "./redraw-step-panel.ts";

const LIST_TOP = 100;
const LIST_BOTTOM = 200;
const ROW_HEIGHT = 40;
const STEP_LIST = '[data-tab-panel="step"]';

interface Row {
  step: number;
  /** Top edge of the row when the list is scrolled to 0. */
  top: number;
  /** Text of a button inside the row (its data-action is "open"); the row's own text otherwise. */
  button?: string;
}

/** A Step list: its boxes are fixed, its rows move with its scrollTop. */
function buildList(rows: Row[]): HTMLElement {
  const list = document.createElement("div");
  list.setAttribute("data-tab-panel", "step");
  list.getBoundingClientRect = () => new DOMRect(0, LIST_TOP, 0, LIST_BOTTOM - LIST_TOP);
  for (const row of rows) {
    const rowElement = document.createElement("div");
    rowElement.setAttribute("data-step", String(row.step));
    if (row.button === undefined) {
      rowElement.textContent = `step ${row.step}`;
    } else {
      const button = document.createElement("button");
      button.setAttribute("data-action", "open");
      button.textContent = row.button;
      rowElement.append(button);
    }
    rowElement.getBoundingClientRect = () =>
      new DOMRect(0, row.top - list.scrollTop, 0, ROW_HEIGHT);
    list.append(rowElement);
  }
  return list;
}

function mountPanel(children: HTMLElement[]): HTMLElement {
  const panel = document.createElement("div");
  panel.append(...children);
  document.body.append(panel);
  return panel;
}

function stepList(panel: HTMLElement): HTMLElement | undefined {
  return panel.querySelector<HTMLElement>(STEP_LIST) ?? undefined;
}

interface RefreshToOptions {
  /** Rows of the new Step list. */
  rows: Row[];
  /** scrollTop the new Step list has when refresh returns. */
  scrollTop: number;
}

/** A refresh that draws `options.rows` as the new Step list, with its scrollTop set to `options.scrollTop`. */
function refreshTo(panel: HTMLElement, options: RefreshToOptions): () => void {
  return () => {
    const next = buildList(options.rows);
    next.scrollTop = options.scrollTop;
    panel.replaceChildren(next);
  };
}

beforeEach(() => {
  document.body.replaceChildren();
});

test("calls options.refresh exactly once", () => {
  const panel = mountPanel([buildList([{ step: 1, top: 110 }])]);
  let calls = 0;
  redrawStepPanel(panel, {
    refresh: () => {
      calls += 1;
    },
    dropped: 0,
  });
  expect(calls).toBe(1);
});

test("with no Step list before and none after, the panel gets no Step list", () => {
  const panel = mountPanel([document.createElement("p")]);
  redrawStepPanel(panel, {
    refresh: () => {
      panel.replaceChildren(document.createElement("p"));
    },
    dropped: 0,
  });
  expect(panel.querySelectorAll(STEP_LIST).length).toBe(0);
});

test("no Step list before but one after: no scrollTop is set, the one refresh left stays", () => {
  const panel = mountPanel([document.createElement("p")]);
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, { rows: [{ step: 1, top: 110 }], scrollTop: 42 }),
    dropped: 0,
  });
  expect(stepList(panel)?.scrollTop).toBe(42);
});

test("newest row in view before refresh keeps the scrollTop that refresh left", () => {
  const rows: Row[] = [
    { step: 1, top: 110 },
    { step: 2, top: 150 },
  ];
  const panel = mountPanel([buildList(rows)]);
  redrawStepPanel(panel, { refresh: refreshTo(panel, { rows, scrollTop: 77 }), dropped: 0 });
  expect(stepList(panel)?.scrollTop).toBe(77);
});

test("a Step list with no row counts as having its newest row in view", () => {
  const panel = mountPanel([buildList([])]);
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, { rows: [{ step: 1, top: 110 }], scrollTop: 61 }),
    dropped: 0,
  });
  expect(stepList(panel)?.scrollTop).toBe(61);
});

test("newest row whose top equals the list bottom is out of view, so the first row below the list top anchors", () => {
  const panel = mountPanel([
    buildList([
      { step: 1, top: 100 },
      { step: 2, top: 200 },
    ]),
  ]);
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, { rows: [{ step: 1, top: 160 }], scrollTop: 0 }),
    dropped: 0,
  });
  expect(stepList(panel)?.scrollTop).toBe(60);
});

test("newest row whose bottom equals the list top is out of view, with no anchor the old scrollTop stays", () => {
  const old = buildList([
    { step: 1, top: 60 },
    { step: 2, top: 90 },
  ]);
  old.scrollTop = 30;
  const panel = mountPanel([old]);
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, {
      rows: [
        { step: 1, top: 60 },
        { step: 2, top: 90 },
      ],
      scrollTop: 99,
    }),
    dropped: 0,
  });
  expect(stepList(panel)?.scrollTop).toBe(30);
});

test("anchor is the first row whose bottom is below the list top; its offset is kept after one dropped step", () => {
  const panel = mountPanel([
    buildList([
      { step: 1, top: 60 },
      { step: 2, top: 120 },
      { step: 3, top: 200 },
    ]),
  ]);
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, {
      rows: [
        { step: 1, top: 140 },
        { step: 2, top: 180 },
      ],
      scrollTop: 0,
    }),
    dropped: 1,
  });
  expect(stepList(panel)?.scrollTop).toBe(20);
});

test("when no row is numbered step minus dropped, the scrollTop is the old list's scrollTop", () => {
  const panel = mountPanel([
    buildList([
      { step: 1, top: 60 },
      { step: 2, top: 120 },
      { step: 3, top: 200 },
    ]),
  ]);
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, { rows: [{ step: 2, top: 180 }], scrollTop: 99 }),
    dropped: 1,
  });
  expect(stepList(panel)?.scrollTop).toBe(0);
});

test("focus moves to the first element in the panel with the same tag, data attributes and text", () => {
  const panel = mountPanel([buildList([{ step: 1, top: 110, button: "Open" }])]);
  panel.querySelector("button")?.focus();
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, {
      rows: [
        { step: 1, top: 110, button: "Close" },
        { step: 2, top: 150, button: "Open" },
        { step: 3, top: 190, button: "Open" },
      ],
      scrollTop: 0,
    }),
    dropped: 0,
  });
  expect(document.activeElement).toBe(panel.querySelectorAll("button")[1]);
});

test("with no matching element after refresh, focus stays where refresh left it", () => {
  const panel = mountPanel([buildList([{ step: 1, top: 110, button: "Open" }])]);
  panel.querySelector("button")?.focus();
  redrawStepPanel(panel, {
    refresh: () => {
      const next = buildList([{ step: 1, top: 110, button: "Close" }]);
      panel.replaceChildren(next);
      next.querySelector("button")?.focus();
    },
    dropped: 0,
  });
  expect(document.activeElement).toBe(panel.querySelector("button"));
});

test("focus outside the panel before refresh is not touched", () => {
  const outside = document.createElement("button");
  outside.textContent = "Open";
  document.body.append(outside);
  const panel = mountPanel([buildList([{ step: 1, top: 110 }])]);
  outside.focus();
  redrawStepPanel(panel, {
    refresh: refreshTo(panel, { rows: [{ step: 1, top: 110, button: "Open" }], scrollTop: 0 }),
    dropped: 0,
  });
  expect(document.activeElement).toBe(outside);
});

test("the matching element is focused with preventScroll true", () => {
  const panel = mountPanel([buildList([{ step: 1, top: 110, button: "Open" }])]);
  panel.querySelector("button")?.focus();
  const seen: FocusOptions[] = [];
  redrawStepPanel(panel, {
    refresh: () => {
      const target = document.createElement("button");
      target.setAttribute("data-action", "open");
      target.textContent = "Open";
      panel.replaceChildren(target);
      target.focus = (options?: FocusOptions) => {
        seen.push(options ?? {});
        HTMLElement.prototype.focus.call(target, options);
      };
    },
    dropped: 0,
  });
  expect(seen).toEqual([{ preventScroll: true }]);
});

test("scrolls nothing else: the page and the canvas keep their scroll positions", () => {
  const canvas = document.createElement("div");
  canvas.scrollTop = 5;
  document.body.append(canvas);
  const rows: Row[] = [
    { step: 1, top: 110 },
    { step: 2, top: 150 },
  ];
  const panel = mountPanel([buildList(rows)]);
  redrawStepPanel(panel, { refresh: refreshTo(panel, { rows, scrollTop: 0 }), dropped: 0 });
  expect({ canvas: canvas.scrollTop, page: window.scrollY }).toEqual({ canvas: 5, page: 0 });
});
