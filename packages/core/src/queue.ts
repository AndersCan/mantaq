import type { InternalEvent } from "./index.ts";

type CancellableProcessEventFn = (event: InternalEvent) => boolean;

export interface InternalQueue {
  readonly length: number;
  push(...events: InternalEvent[]): void;
  clear(): void;
  settled(): Promise<void>;
  processCancellable(processEvent: CancellableProcessEventFn): void;
}

export function InternalQueue(): InternalQueue {
  let queue: InternalEvent[] = [];
  let index = 0;
  let processing = false;
  let settledResolvers: Array<() => void> = [];

  function flushResolvers(): void {
    const resolvers = settledResolvers.splice(0);
    for (const resolve of resolvers) resolve();
  }

  function process(processEvent: CancellableProcessEventFn): void {
    if (processing) return;
    processing = true;
    try {
      while (index < queue.length) {
        const event = queue[index];
        index++;
        if (!processEvent(event)) break;
      }
    } finally {
      queue.length = 0;
      index = 0;
      processing = false;
      flushResolvers();
    }
  }

  return {
    get length(): number {
      return queue.length - index;
    },

    push(...events: InternalEvent[]): void {
      queue.push(...events);
    },

    clear(): void {
      queue.length = 0;
      index = 0;
      flushResolvers();
    },

    settled(): Promise<void> {
      // Stryker disable next-line ArithmeticOperator -- when not processing, `index` is always 0 (reset in `finally`), so `length - index` and `length + index` are equal; the guard is unchanged.
      if (queue.length - index === 0 && !processing) {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        settledResolvers.push(resolve);
      });
    },

    processCancellable(processEvent: CancellableProcessEventFn): void {
      process(processEvent);
    },
  };
}
