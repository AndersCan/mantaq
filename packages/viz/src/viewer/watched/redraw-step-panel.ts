export interface RedrawStepPanelOptions {
  /** Draws the panel's content again (it replaces the panel's children). */
  refresh: () => void;
  /** How many of the oldest steps the take dropped (`TakeResult` in watched/take-state.ts); 0 or more. */
  dropped: number;
}

interface StepAnchor {
  step: number;
  offset: number;
}

interface ReadPlanOptions {
  dropped: number;
}

interface RestoreFocusOptions {
  signature: FocusSignature | undefined;
}

interface ReaderPlan {
  dropped: number;
  scrollTop: number;
  isNewestInView: boolean;
  anchor: StepAnchor | undefined;
}

interface FocusSignature {
  tagName: string;
  text: string;
  attributes: Map<string, string>;
}

const STEP_LIST = '[data-tab-panel="step"]';
const STEP_ROW = "[data-step]";

/**
 * Redraws `panel` for a step a watched app took (ADR 0007) and keeps the reader's place: the scroll position
 * of the Step list and the focused element. A caller must know that `refresh` runs exactly once.
 */
export function redrawStepPanel(panel: HTMLElement, options: RedrawStepPanelOptions): void {
  const before = stepList(panel);
  const plan = before === undefined ? undefined : readPlan(before, { dropped: options.dropped });
  const savedFocus = focusedSignature(panel);
  options.refresh();
  const after = stepList(panel);
  if (plan !== undefined && after !== undefined) after.scrollTop = scrolledTop(plan, after);
  restoreFocus(panel, { signature: savedFocus });
}

function stepList(panel: HTMLElement): HTMLElement | undefined {
  return panel.querySelector<HTMLElement>(STEP_LIST) ?? undefined;
}

function stepRows(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>(STEP_ROW));
}

function readPlan(list: HTMLElement, options: ReadPlanOptions): ReaderPlan {
  const rows = stepRows(list);
  const newest = rows[rows.length - 1];
  return {
    dropped: options.dropped,
    scrollTop: list.scrollTop,
    isNewestInView: newest === undefined || isInView(newest, list),
    anchor: findAnchor(rows, list),
  };
}

function isInView(row: HTMLElement, list: HTMLElement): boolean {
  const rowBox = row.getBoundingClientRect();
  const listBox = list.getBoundingClientRect();
  return rowBox.top < listBox.bottom && rowBox.bottom > listBox.top;
}

function findAnchor(rows: HTMLElement[], list: HTMLElement): StepAnchor | undefined {
  const listTop = list.getBoundingClientRect().top;
  for (const row of rows) {
    const rowBox = row.getBoundingClientRect();
    if (rowBox.bottom > listTop) {
      return { step: Number(row.dataset.step), offset: rowBox.top - listTop };
    }
  }
  return undefined;
}

function scrolledTop(plan: ReaderPlan, list: HTMLElement): number {
  if (plan.isNewestInView) return list.scrollTop;
  const anchor = plan.anchor;
  if (anchor === undefined) return plan.scrollTop;
  const targetStep = anchor.step - plan.dropped;
  const row = stepRows(list).find((candidate) => Number(candidate.dataset.step) === targetStep);
  if (row === undefined) return plan.scrollTop;
  const offset = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
  return list.scrollTop + offset - anchor.offset;
}

function focusedSignature(panel: HTMLElement): FocusSignature | undefined {
  const active = panel.ownerDocument.activeElement;
  if (!(active instanceof HTMLElement) || !panel.contains(active)) return undefined;
  return signatureOf(active);
}

function restoreFocus(panel: HTMLElement, options: RestoreFocusOptions): void {
  const signature = options.signature;
  if (signature === undefined) return;
  const target = Array.from(panel.querySelectorAll<HTMLElement>("*")).find((element) =>
    matchesSignature(element, signature),
  );
  target?.focus({ preventScroll: true });
}

function signatureOf(element: Element): FocusSignature {
  const attributes = new Map<string, string>();
  for (const attribute of Array.from(element.attributes)) {
    if (attribute.name.startsWith("data-")) attributes.set(attribute.name, attribute.value);
  }
  return { tagName: element.tagName, text: element.textContent ?? "", attributes };
}

function matchesSignature(element: Element, signature: FocusSignature): boolean {
  const candidate = signatureOf(element);
  if (candidate.tagName !== signature.tagName) return false;
  if (candidate.text !== signature.text) return false;
  return sameAttributes(candidate.attributes, signature.attributes);
}

function sameAttributes(left: Map<string, string>, right: Map<string, string>): boolean {
  if (left.size !== right.size) return false;
  for (const [name, value] of left) {
    if (right.get(name) !== value) return false;
  }
  return true;
}
