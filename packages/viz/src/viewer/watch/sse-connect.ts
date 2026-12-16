import { Either } from "@mantaq/utils";
import type { VizWatchMessage } from "../../schema.ts";
import { parseWatchMessage } from "../../validate/watch-message.ts";
import type { WatchConnection, WatchNotice } from "./mount-watch.ts";

/** The longest `data` a page reads, in UTF-16 code units (`string.length`); a longer one is not parsed. */
export const WATCH_MAX_MESSAGE_CHARS = 1_000_000;

/** The part of the browser's `EventSource` that `sseConnect` uses. */
export interface WatchEventSource {
  readonly readyState: number;
  addEventListener(type: "message" | "error", listener: (event: { data?: unknown }) => void): void;
  close(): void;
}

export interface SseConnectOptions {
  /** The browser's `EventSource`, or a fake. */
  EventSource: new (url: string) => WatchEventSource;
}

const EVENT_SOURCE_CLOSED = 2;

/** A watch connection over server-sent events; each `connect` opens its own source and stops it once. */
export function sseConnect(url: string, options: SseConnectOptions): WatchConnection {
  return {
    source: url,
    connect(receive) {
      const source = new options.EventSource(url);
      let isStopped = false;
      source.addEventListener("message", (event) => {
        if (!isStopped) receive(readMessage(event.data));
      });
      source.addEventListener("error", () => {
        if (isStopped) return;
        receive({ kind: "lost", retrying: source.readyState !== EVENT_SOURCE_CLOSED });
      });
      return () => {
        if (isStopped) return;
        isStopped = true;
        source.close();
      };
    },
  };
}

function readMessage(data: unknown): VizWatchMessage | WatchNotice {
  if (typeof data !== "string") return unreadable("expected text");
  if (data.length > WATCH_MAX_MESSAGE_CHARS) {
    return unreadable(`longer than ${WATCH_MAX_MESSAGE_CHARS} characters`);
  }
  const parsed = parseWatchMessage(data);
  if (Either.isLeft(parsed)) return { kind: "unreadable", issues: parsed[0] };
  return parsed[1];
}

function unreadable(message: string): WatchNotice {
  return { kind: "unreadable", issues: [{ path: "$", message }] };
}
