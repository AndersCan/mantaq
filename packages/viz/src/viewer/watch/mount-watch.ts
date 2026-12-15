/**
 * Browser entry for watching a running app (ADR 0007): the page shows what the app sends and sends nothing back.
 */
import type { VizWatchMessage } from "../../schema.ts";
import type { VizIssue } from "../../validate.ts";
import { createStatusLine } from "../watch-status/status-line.ts";
import { watchScreen } from "./watch-screen.ts";

/** What a transport tells the page besides the app's messages. */
export type WatchNotice =
  | { kind: "lost"; retrying: boolean }
  | { kind: "unreadable"; issues: VizIssue[] };

/** A watched app's stream of messages, over any transport. */
export interface WatchConnection {
  /** Where the messages come from, as the page names it (a URL). */
  source: string;
  /** Starts passing each input to `take`, in order; returns the stop. */
  connect(receive: (input: VizWatchMessage | WatchNotice) => void): () => void;
}

export interface MountWatchOptions {
  /** Where the app's messages come from. */
  connection: WatchConnection;
  /** The clock: the status line names the time of a loss or a reconnect. */
  now: () => Date;
}

/**
 * Shows in `root` the machines a watched app sends over `options.connection`: a viewer for one, the flow board
 * for several, and a status line at the top of `root` while there is news. Returns the stop.
 */
export function mountWatch(root: HTMLElement, options: MountWatchOptions): () => void {
  const { connection } = options;
  const status = createStatusLine(root, { source: connection.source, now: options.now });
  const take = watchScreen(root, {
    mounted: () => status.place(),
    failed: (failure) => status.showDrawFailure(failure),
  });
  status.place();
  return connection.connect((input) => {
    status.take(input);
    if (input.kind === "open" || input.kind === "step") take(input);
  });
}

export { sseConnect } from "./sse-connect.ts";
export { WATCH_MAX_MESSAGE_CHARS } from "./sse-connect.ts";
export type { SseConnectOptions, WatchEventSource } from "./sse-connect.ts";
