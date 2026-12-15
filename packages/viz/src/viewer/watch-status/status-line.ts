import type { VizWatchMessage } from "../../schema.ts";
import type { WatchNotice } from "../watch/mount-watch.ts";
import type { WatchFailure } from "../watch/watch-screen.ts";
import { nextMemory, statusText } from "./status-text.ts";
import type { StatusMemory, WatchStatus } from "./status-text.ts";

export interface StatusLineOptions {
  /** Where the messages come from, as the page names it. */
  source: string;
  /** The clock. */
  now: () => Date;
}

/** The status line of one watch. */
export interface StatusLine {
  /** Judges one input of the connection, then places the line. */
  take(input: VizWatchMessage | WatchNotice): void;
  /** Puts the line where it belongs in the root, again after something replaced the root's children. */
  place(): void;
  /** Says a machine could not be drawn, then places the line. */
  showDrawFailure(failure: WatchFailure): void;
}

/** Creates the line in root; it appears at the first place() that has text and is removed while it has none. */
export function createStatusLine(root: HTMLElement, options: StatusLineOptions): StatusLine {
  const element = document.createElement("p");
  element.className = "run-notice";
  element.setAttribute("role", "status");
  element.setAttribute("data-watch-status", "");
  let memory: StatusMemory = { status: { kind: "waiting" }, viz: undefined };

  function place(): void {
    const text = statusText(memory.status, { source: options.source });
    if (text === undefined) {
      element.remove();
      return;
    }
    element.textContent = text;
    if (root.firstElementChild !== element) {
      root.prepend(element);
    }
  }

  return {
    take(input) {
      memory = nextMemory(memory, { input, now: options.now });
      place();
    },
    place,
    showDrawFailure(failure) {
      const status: WatchStatus = {
        kind: "drawFailed",
        machine: failure.machine,
        message: failure.message,
      };
      memory = { status, viz: memory.viz };
      place();
    },
  };
}
