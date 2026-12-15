import type { WatchEventSource } from "./sse-connect.ts";

/** One event source a test drives by hand. */
interface FakeEventSource extends WatchEventSource {
  readonly url: string;
  /** True once `close()` was called. */
  readonly isClosed: boolean;
  /** Sends a "message" event with this `data` to every "message" listener. */
  message(data: unknown): void;
  /** Sets `readyState`, then sends an "error" event to every "error" listener. */
  error(readyState: number): void;
}

/** A fake `EventSource` constructor and every source it made. */
export interface FakeEventSources {
  EventSource: new (url: string) => FakeEventSource;
  /** Every source made, oldest first. */
  made(): FakeEventSource[];
}

/** What a listener of a fake source hears. */
interface SourceEvent {
  data?: unknown;
}

interface Registration {
  type: "message" | "error";
  listener: (event: SourceEvent) => void;
}

/** Fake event sources: each starts in `readyState` 0 (connecting) and sends only what a test tells it to. */
export function fakeEventSources(): FakeEventSources {
  const made: FakeEventSource[] = [];
  class Source implements FakeEventSource {
    readyState = 0;
    isClosed = false;
    readonly url: string;
    readonly #registered: Registration[] = [];
    constructor(url: string) {
      this.url = url;
      made.push(this);
    }
    // The DOM's own shape: (type, listener).
    addEventListener(...[type, listener]: Parameters<WatchEventSource["addEventListener"]>): void {
      this.#registered.push({ type, listener });
    }
    close(): void {
      this.isClosed = true;
      this.readyState = 2;
    }
    message(data: unknown): void {
      for (const each of this.#registered) if (each.type === "message") each.listener({ data });
    }
    error(readyState: number): void {
      this.readyState = readyState;
      for (const each of this.#registered) if (each.type === "error") each.listener({});
    }
  }
  return { EventSource: Source, made: () => [...made] };
}
