import type { WatchConnection, WatchNotice } from "./mount-watch.ts";
import type { VizWatchMessage } from "../../schema.ts";

/** A connection a test feeds by hand. */
export interface FakeConnection {
  connection: WatchConnection;
  /** Passes `input` to the page's `take`; false when nothing is connected, and the input is dropped. */
  feed(input: VizWatchMessage | WatchNotice): boolean;
  /** True once the page called the stop `connect` returned. */
  isStopped(): boolean;
}

/** One fake connection named `source`; a second `connect` replaces the first receiver. */
export function fakeConnection(source: string): FakeConnection {
  let take: ((input: VizWatchMessage | WatchNotice) => void) | undefined;
  let stopped = false;
  return {
    connection: {
      source,
      connect(receive) {
        take = receive;
        stopped = false;
        return () => {
          take = undefined;
          stopped = true;
        };
      },
    },
    feed(input) {
      if (take === undefined) return false;
      take(input);
      return true;
    },
    isStopped: () => stopped,
  };
}
