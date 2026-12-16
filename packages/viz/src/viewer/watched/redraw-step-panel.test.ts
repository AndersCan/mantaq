// @vitest-environment happy-dom
import { beforeEach, expect, test } from "vite-plus/test";
import { redrawStepPanel } from "./redraw-step-panel.ts";

const LIST_TOP = 100;
const LIST_BOTTOM = 200;
const ROW_HEIGHT = 40;

interface Row {
  step: number;
  top: number;
  extra?: string;
}

function buildList(rows: Row[]): HTMLElement {
  const list = document.createElement("div");
  list.setAttribute("data-tab-panel", "step");
  list.getBoundingClientRect = () => new DOMRect(0, LIST_TOP, 0, LIST_BOTTOM - LIST_TOP);
  for (const row of rows) {
    const rowElement = document.createElement("div");
    rowElement.setAttribute("data-step", String(row.step));
    if (row.extra !== undefined) rowElement.setAttribute("data-extra", row.extra);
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

beforeEach(() => {
  document.body.replaceChildren();
});

test("the anchor offset is restored on the row that moved up by one dropped step", () => {
  const panel = mountPanel([
    buildList([
      { step: 1, top: 60 },
      { step: 2, top: 120 },
      { step: 3, top: 200 },
    ]),
  ]);
  redrawStepPanel(panel, {
    refresh: () => {
      panel.replaceChildren(buildList([{ step: 1, top: 130 }]));
    },
    dropped: 1,
  });
  const list = panel.querySelector<HTMLElement>('[data-tab-panel="step"]');
  expect(list?.scrollTop).toBe(10);
});

test("an anchor whose step was dropped below 1 leaves the old scrollTop", () => {
  const old = buildList([
    { step: 1, top: 60 },
    { step: 2, top: 300 },
  ]);
  old.scrollTop = 15;
  const panel = mountPanel([old]);
  redrawStepPanel(panel, {
    refresh: () => {
      panel.replaceChildren(buildList([{ step: 1, top: 110 }]));
    },
    dropped: 5,
  });
  const list = panel.querySelector<HTMLElement>('[data-tab-panel="step"]');
  expect(list?.scrollTop).toBe(15);
});

test("an empty old list with a new list keeps the scrollTop refresh left", () => {
  const panel = mountPanel([buildList([])]);
  redrawStepPanel(panel, {
    refresh: () => {
      const next = buildList([{ step: 1, top: 110 }]);
      next.scrollTop = 9;
      panel.replaceChildren(next);
    },
    dropped: 0,
  });
  const list = panel.querySelector<HTMLElement>('[data-tab-panel="step"]');
  expect(list?.scrollTop).toBe(9);
});

interface OpenButtonOptions {
  action: string;
  text: string;
}

function openButton(tagName: string, options: OpenButtonOptions): HTMLElement {
  const element = document.createElement(tagName);
  element.setAttribute("data-action", options.action);
  element.textContent = options.text;
  return element;
}

/** Focuses an "Open" button in a panel, refreshes the panel to `next`, and returns what has focus then. */
function focusAfterRefresh(next: HTMLElement): Element | undefined {
  const panel = mountPanel([openButton("button", { action: "open", text: "Open" })]);
  panel.querySelector<HTMLElement>("button")?.focus();
  redrawStepPanel(panel, {
    refresh: () => {
      panel.replaceChildren(next);
    },
    dropped: 0,
  });
  return document.activeElement ?? undefined;
}

test("focus goes to an identical element", () => {
  const next = openButton("button", { action: "open", text: "Open" });
  expect(focusAfterRefresh(next)).toBe(next);
});

test("focus is not moved to an element whose text differs", () => {
  const next = openButton("button", { action: "open", text: "Close" });
  expect(focusAfterRefresh(next)).not.toBe(next);
});

test("focus is not moved to an element whose tag differs", () => {
  const next = openButton("div", { action: "open", text: "Open" });
  expect(focusAfterRefresh(next)).not.toBe(next);
});

test("focus is not moved to an element whose data attribute value differs", () => {
  const next = openButton("button", { action: "close", text: "Open" });
  expect(focusAfterRefresh(next)).not.toBe(next);
});

test("focus is not moved to an element that has an extra data attribute", () => {
  const next = openButton("button", { action: "open", text: "Open" });
  next.setAttribute("data-extra", "1");
  expect(focusAfterRefresh(next)).not.toBe(next);
});

test("focus outside the panel is not moved onto a matching element inside it", () => {
  const outside = openButton("button", { action: "open", text: "Open" });
  document.body.append(outside);
  const panel = mountPanel([buildList([{ step: 1, top: 110 }])]);
  outside.focus();
  redrawStepPanel(panel, {
    refresh: () => {
      panel.replaceChildren(openButton("button", { action: "open", text: "Open" }));
    },
    dropped: 0,
  });
  expect(document.activeElement).toBe(outside);
});
