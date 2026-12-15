// @vitest-environment happy-dom
import { describe, expect, test } from "vite-plus/test";
import { watchControls } from "./watch-controls.ts";

interface RenderOptions {
  newest: number;
}

function render(
  stepsShown: number,
  options: RenderOptions,
): { result: HTMLElement[]; calls: number[] } {
  const calls: number[] = [];
  const result = watchControls(document, {
    stepsShown,
    stepsKept: options.newest,
    rewind: (length) => {
      calls.push(length);
    },
  });
  return { result, calls };
}

function buttonEls(result: HTMLElement[]): HTMLButtonElement[] {
  return result.flatMap((el) => Array.from(el.querySelectorAll("button")));
}

interface ClickButtonOptions {
  action: string;
}

function clickButton(result: HTMLElement[], options: ClickButtonOptions): void {
  const found = buttonEls(result).find(
    (b) => b.getAttribute("data-explore-action") === options.action,
  );
  found?.click();
}

function buttonsOf(result: HTMLElement[]) {
  return buttonEls(result).map((b) => ({
    action: b.getAttribute("data-explore-action") ?? "",
    type: b.getAttribute("type") ?? "",
    disabled: b.hasAttribute("disabled"),
    text: b.textContent ?? "",
  }));
}

function containersOf(result: HTMLElement[]) {
  return result.map((el) => ({
    tag: el.tagName.toLowerCase(),
    className: el.getAttribute("class") ?? "",
  }));
}

function behindOf(result: HTMLElement[]) {
  const nodes = result.flatMap((el) => [el, ...Array.from(el.querySelectorAll("*"))]);
  const marked = nodes.filter((el) => el.hasAttribute("data-watch-behind"));
  return marked.map((el) => ({
    tag: el.tagName.toLowerCase(),
    className: el.getAttribute("class") ?? "",
    text: el.textContent ?? "",
  }));
}

describe("watchControls contract", () => {
  test("at 0 with 0 kept: Back and Now are both disabled, no behind note, controls div first", () => {
    const { result } = render(0, { newest: 0 });
    expect({
      containers: containersOf(result),
      buttons: buttonsOf(result),
      behind: behindOf(result),
    }).toEqual({
      containers: [{ tag: "div", className: "explore-controls" }],
      buttons: [
        { action: "back", type: "button", disabled: true, text: "Back" },
        { action: "now", type: "button", disabled: true, text: "Now" },
      ],
      behind: [],
    });
  });

  test("Back is disabled when at is 0; Now is enabled when at is below newest; behind note shown", () => {
    const { result } = render(0, { newest: 3 });
    expect({
      first: containersOf(result).slice(0, 1),
      buttons: buttonsOf(result),
      behind: behindOf(result),
    }).toEqual({
      first: [{ tag: "div", className: "explore-controls" }],
      buttons: [
        { action: "back", type: "button", disabled: true, text: "Back" },
        { action: "now", type: "button", disabled: false, text: "Now" },
      ],
      behind: [
        {
          tag: "p",
          className: "muted",
          text: "The app has moved on since this step.",
        },
      ],
    });
  });

  test("Back and Now are both enabled when at is 2 and newest is 3; behind note shown", () => {
    const { result } = render(2, { newest: 3 });
    expect({
      first: containersOf(result).slice(0, 1),
      buttons: buttonsOf(result),
      behind: behindOf(result),
    }).toEqual({
      first: [{ tag: "div", className: "explore-controls" }],
      buttons: [
        { action: "back", type: "button", disabled: false, text: "Back" },
        { action: "now", type: "button", disabled: false, text: "Now" },
      ],
      behind: [
        {
          tag: "p",
          className: "muted",
          text: "The app has moved on since this step.",
        },
      ],
    });
  });

  test("Now is disabled when at equals newest; no behind note", () => {
    const { result } = render(3, { newest: 3 });
    expect({
      containers: containersOf(result),
      buttons: buttonsOf(result),
      behind: behindOf(result),
    }).toEqual({
      containers: [{ tag: "div", className: "explore-controls" }],
      buttons: [
        { action: "back", type: "button", disabled: false, text: "Back" },
        { action: "now", type: "button", disabled: true, text: "Now" },
      ],
      behind: [],
    });
  });

  test("a click on Back calls rewind with at minus one", () => {
    const { result, calls } = render(2, { newest: 3 });
    clickButton(result, { action: "back" });
    expect(calls).toEqual([1]);
  });

  test("a click on Back from at 1 calls rewind with 0", () => {
    const { result, calls } = render(1, { newest: 3 });
    clickButton(result, { action: "back" });
    expect(calls).toEqual([0]);
  });

  test("a click on Now calls rewind with Number.POSITIVE_INFINITY", () => {
    const { result, calls } = render(1, { newest: 3 });
    clickButton(result, { action: "now" });
    expect(calls).toEqual([Number.POSITIVE_INFINITY]);
  });

  test("a click on Now calls rewind with Number.POSITIVE_INFINITY when newest is well past at", () => {
    const { result, calls } = render(0, { newest: 5 });
    clickButton(result, { action: "now" });
    expect(calls).toEqual([Number.POSITIVE_INFINITY]);
  });

  test("building the controls does not call rewind", () => {
    const { calls } = render(2, { newest: 3 });
    expect(calls).toEqual([]);
  });
});
