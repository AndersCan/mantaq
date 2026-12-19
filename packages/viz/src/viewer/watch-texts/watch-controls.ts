export interface WatchControlsOptions {
  /** How many steps the reader is after: the length of the step list shown. */
  stepsShown: number;
  /** How many steps the page kept when the tab was drawn (`VizDriver.watched().length`); at least `stepsShown`. */
  stepsKept: number;
  /** Shows the first `length` kept steps; a `length` past the last shows them all (mount/walk.ts `rewindView`). */
  rewind: (length: number) => void;
}

interface ControlButtonOptions {
  label: string;
  action: string;
  disabled: boolean;
  onClick: () => void;
}

function controlButton(doc: Document, options: ControlButtonOptions): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.setAttribute("data-explore-action", options.action);
  button.textContent = options.label;
  if (options.disabled) {
    button.disabled = true;
  }
  button.addEventListener("click", options.onClick);
  return button;
}

/**
 * The Step tab's controls in a watch (ADR 0007). Back and Now move the reader, never the app, so there is no
 * Reset. Back is disabled at step 0; Now is disabled once `stepsShown` reaches `stepsKept`. The behind note
 * appears only while `stepsShown` is below `stepsKept`. Callers get the controls div first, then the note when
 * there is one.
 */
export function watchControls(doc: Document, options: WatchControlsOptions): HTMLElement[] {
  const controls = doc.createElement("div");
  controls.className = "explore-controls";
  controls.append(
    controlButton(doc, {
      label: "Back",
      action: "back",
      disabled: options.stepsShown === 0,
      onClick: () => options.rewind(options.stepsShown - 1),
    }),
    controlButton(doc, {
      label: "Now",
      action: "now",
      disabled: options.stepsShown >= options.stepsKept,
      onClick: () => options.rewind(Number.POSITIVE_INFINITY),
    }),
  );
  if (options.stepsShown >= options.stepsKept) {
    return [controls];
  }
  const note = doc.createElement("p");
  note.className = "muted";
  note.setAttribute("data-watch-behind", "");
  note.textContent = "The app has moved on since this step.";
  return [controls, note];
}
