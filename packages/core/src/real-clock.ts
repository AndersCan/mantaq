import type { Clock, ClockIntervalOptions, ClockTimerOptions } from "./clock.ts";

/** The longest delay a platform timer can hold (24.8 days); a longer one would fire at once. */
const MAX_PLATFORM_DELAY = 2_147_483_647;

export function RealClock(): Clock {
  /** Stops a live timer, by the id its caller holds: the platform handle changes while a long delay waits. */
  const stops = new Map<number, () => void>();
  let nextId = 1;

  function arm(delay: number, timer: ClockIntervalOptions & { repeats: boolean }): number {
    const { signal, cb, repeats } = timer;
    if (signal?.aborted) return -1;
    const timerId = nextId++;
    let handle: ReturnType<typeof globalThis.setTimeout> | undefined;

    function stop(): void {
      globalThis.clearTimeout(handle);
      signal?.removeEventListener("abort", stop);
      stops.delete(timerId);
    }

    function wait(left: number): void {
      handle = globalThis.setTimeout(
        () => {
          if (left > MAX_PLATFORM_DELAY) return wait(left - MAX_PLATFORM_DELAY);
          if (repeats) wait(delay);
          else stop();
          cb();
        },
        Math.min(left, MAX_PLATFORM_DELAY),
      );
    }

    stops.set(timerId, stop);
    // Stryker disable next-line ObjectLiteral,BooleanLiteral -- `stop` removes its own listener, so the `once` flag is redundant.
    signal?.addEventListener("abort", stop, { once: true });
    if (repeats && delay <= MAX_PLATFORM_DELAY) handle = globalThis.setInterval(cb, delay);
    else wait(delay);
    return timerId;
  }

  function clear(timerId: number): void {
    stops.get(timerId)?.();
  }

  return {
    now: () => Date.now(),
    setTimeout: (delay, { signal, cb }: ClockTimerOptions) =>
      arm(delay, { signal, cb, repeats: false }),
    clearTimeout: clear,
    setInterval: (delay, { signal, cb }) => arm(delay, { signal, cb, repeats: true }),
    clearInterval: clear,
  };
}
