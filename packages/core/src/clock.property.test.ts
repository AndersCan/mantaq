import { RealClock } from "./real-clock.ts";
import { VirtualClock } from "./virtual-clock.ts";
import { fc, anyDuration, anySmallDuration, runProperty } from "@mantaq/pbt";
import { afterEach, beforeEach, expect, test, describe, vi } from "vite-plus/test";

interface TimerJob {
  id: number;
  ms: number;
}

interface IntervalJob {
  id: number;
  ms: number;
  next: number;
}

function referenceRun(options: {
  timers: TimerJob[];
  intervals: IntervalJob[];
  target: number;
}): string[] {
  const { timers, intervals, target } = options;
  const events: string[] = [];
  const remaining = timers.map((job) => ({ ...job, fired: false }));
  const active = intervals.map((intervalJob) => ({ ...intervalJob }));
  while (true) {
    let earliest: number | undefined;
    for (const job of remaining) {
      if (!job.fired && job.ms <= target && (earliest === undefined || job.ms <= earliest)) {
        earliest = job.ms;
      }
    }
    for (const intervalJob of active) {
      if (intervalJob.next <= target && (earliest === undefined || intervalJob.next <= earliest)) {
        earliest = intervalJob.next;
      }
    }
    if (earliest === undefined) break;
    for (const job of remaining) {
      if (!job.fired && job.ms === earliest) {
        job.fired = true;
        events.push(`t${job.id}`);
      }
    }
    for (const intervalJob of active) {
      if (intervalJob.next === earliest) {
        events.push(`idx${intervalJob.id}`);
        intervalJob.next = earliest + intervalJob.ms;
      }
    }
  }
  return events;
}

function referencePending(options: {
  timers: TimerJob[];
  intervals: IntervalJob[];
  target: number;
}): boolean {
  return options.timers.some((job) => job.ms > options.target) || options.intervals.length > 0;
}

describe("VirtualClock property tests", () => {
  test("timers and intervals call back exactly per deadline for any schedule", () => {
    runProperty(
      fc.tuple(
        fc.array(anyDuration, { maxLength: 6 }),
        fc.array(fc.integer({ min: 1, max: 200 }), { maxLength: 4 }),
        anyDuration,
      ),
      ([timerDurations, intervalDurations, target]) => {
        const clock = VirtualClock();
        const events: string[] = [];
        const timers: TimerJob[] = [];
        for (const duration of timerDurations) {
          const timerId = clock.setTimeout(duration, { cb: () => events.push(`t${timerId}`) });
          timers.push({ id: timerId, ms: duration });
        }
        const intervals: IntervalJob[] = [];
        for (const duration of intervalDurations) {
          const timerId = clock.setInterval(duration, { cb: () => events.push(`idx${timerId}`) });
          intervals.push({ id: timerId, ms: duration, next: duration });
        }

        clock.advance(target);

        const expected = referenceRun({ timers, intervals, target });
        if (events.join(",") !== expected.join(",")) return false;

        const expectedPending = referencePending({ timers, intervals, target });
        if (clock.hasPending() !== expectedPending) return false;

        if (clock.now() !== target) return false;

        return true;
      },
    );
  });

  test("property runs never let aborted or cleared timers call back", () => {
    runProperty(
      fc.tuple(
        fc.array(anyDuration, { maxLength: 6 }),
        fc.array(fc.boolean(), { maxLength: 6 }),
        anyDuration,
      ),
      ([durations, aborted, target]) => {
        const clock = VirtualClock();
        const fired = new Set<number>();
        const controllers = new Map<number, AbortController>();
        for (let index = 0; index < durations.length; index++) {
          const controller = new AbortController();
          const timerId = clock.setTimeout(durations[index], {
            cb: () => {
              fired.add(timerId);
            },
            signal: controller.signal,
          });
          controllers.set(timerId, controller);
          if (aborted[index] === true) controller.abort();
        }

        clock.advance(target);

        for (const timerId of controllers.keys()) {
          if (controllers.get(timerId)?.signal.aborted) {
            if (fired.has(timerId)) return false;
          } else if (durations[timerId - 1] <= target) {
            if (!fired.has(timerId)) return false;
          }
        }
        return true;
      },
    );
  });
});

function withNumericDesc(first: number, ...rest: number[]): number {
  const second = rest[0] ?? 0;
  return second - first;
}

describe("VirtualClock firing-order property tests", () => {
  test("timers call back in deadline order regardless of registration order", () => {
    runProperty(
      fc.tuple(fc.array(anySmallDuration, { minLength: 2, maxLength: 12 }), anyDuration),
      ([deadlines, target]) => {
        const clock = VirtualClock();
        const fired: Array<{ ms: number }> = [];
        for (const deadline of deadlines) {
          clock.setTimeout(deadline, { cb: () => fired.push({ ms: deadline }) });
        }

        clock.advance(target);

        const pendingJobs: Array<{ ms: number; orderIndex: number }> = [];
        for (let orderIndex = 0; orderIndex < deadlines.length; orderIndex++) {
          const deadline = deadlines[orderIndex];
          if (deadline !== undefined && deadline <= target)
            pendingJobs.push({ ms: deadline, orderIndex });
        }
        const expectedOrder: number[] = [];
        while (pendingJobs.length > 0) {
          let minIdx = 0;
          for (let scanIdx = 1; scanIdx < pendingJobs.length; scanIdx++) {
            const candidate = pendingJobs[scanIdx];
            const best = pendingJobs[minIdx];
            if (candidate === undefined || best === undefined) return false;
            if (
              candidate.ms < best.ms ||
              (candidate.ms === best.ms && candidate.orderIndex < best.orderIndex)
            ) {
              minIdx = scanIdx;
            }
          }
          const chosen = pendingJobs.splice(minIdx, 1)[0];
          if (chosen) expectedOrder.push(chosen.ms);
        }
        if (fired.length !== expectedOrder.length) return false;
        for (let index = 0; index < expectedOrder.length; index++) {
          const firedAt = fired[index];
          if (!firedAt || firedAt.ms !== expectedOrder[index]) return false;
        }
        return true;
      },
    );
  });

  test("timers registered in reverse deadline order still call back in time order", () => {
    runProperty(
      fc.tuple(fc.array(anySmallDuration, { minLength: 2, maxLength: 12 }), anyDuration),
      ([durations, target]) => {
        const deadlines = [...durations].sort(withNumericDesc);
        const clock = VirtualClock();
        const fired: Array<{ ms: number }> = [];
        for (const deadline of deadlines) {
          clock.setTimeout(deadline, { cb: () => fired.push({ ms: deadline }) });
        }

        clock.advance(target);

        const pendingJobs: Array<{ ms: number; orderIndex: number }> = [];
        for (let orderIndex = 0; orderIndex < deadlines.length; orderIndex++) {
          const deadline = deadlines[orderIndex];
          if (deadline !== undefined && deadline <= target)
            pendingJobs.push({ ms: deadline, orderIndex });
        }
        const expectedOrder: number[] = [];
        while (pendingJobs.length > 0) {
          let minIdx = 0;
          for (let scanIdx = 1; scanIdx < pendingJobs.length; scanIdx++) {
            const candidate = pendingJobs[scanIdx];
            const best = pendingJobs[minIdx];
            if (candidate === undefined || best === undefined) return false;
            if (
              candidate.ms < best.ms ||
              (candidate.ms === best.ms && candidate.orderIndex < best.orderIndex)
            ) {
              minIdx = scanIdx;
            }
          }
          const chosen = pendingJobs.splice(minIdx, 1)[0];
          if (chosen) expectedOrder.push(chosen.ms);
        }
        if (fired.length !== expectedOrder.length) return false;
        for (let index = 0; index < expectedOrder.length; index++) {
          const firedAt = fired[index];
          if (!firedAt || firedAt.ms !== expectedOrder[index]) return false;
        }
        return true;
      },
    );
  });
});

describe("VirtualClock boundary property tests", () => {
  test("timers scheduled at or around the advance target call back exactly", () => {
    runProperty(
      fc.tuple(
        fc.integer({ min: 0, max: 1000 }),
        fc.array(fc.integer({ min: -2, max: 2 }), { maxLength: 5 }),
        fc.array(fc.integer({ min: 1, max: 200 }), { maxLength: 3 }),
      ),
      ([target, offsets, intervalDurations]) => {
        const clock = VirtualClock();
        const events: string[] = [];
        const timers: TimerJob[] = [];
        for (const offset of offsets) {
          const deadline = Math.max(0, target + offset);
          const timerId = clock.setTimeout(deadline, { cb: () => events.push(`t${timerId}`) });
          timers.push({ id: timerId, ms: deadline });
        }
        const intervals: IntervalJob[] = [];
        for (const duration of intervalDurations) {
          const timerId = clock.setInterval(duration, { cb: () => events.push(`idx${timerId}`) });
          intervals.push({ id: timerId, ms: duration, next: duration });
        }

        clock.advance(target);

        const expected = referenceRun({ timers, intervals, target });
        return events.join(",") === expected.join(",");
      },
    );
  });
});

describe("VirtualClock pre-aborted signal property tests", () => {
  test("setTimeout with an already-aborted signal returns -1 for any ms", () => {
    runProperty(anyDuration, (duration) => {
      const clock = VirtualClock();
      const controller = new AbortController();
      controller.abort();
      if (clock.setTimeout(duration, { signal: controller.signal, cb: () => {} }) !== -1) {
        return false;
      }
      if (clock.hasPending()) return false;
      return true;
    });
  });

  test("setInterval with an already-aborted signal returns -1 for any ms", () => {
    runProperty(fc.integer({ min: 1, max: 1000 }), (duration) => {
      const clock = VirtualClock();
      const controller = new AbortController();
      controller.abort();
      if (clock.setInterval(duration, { signal: controller.signal, cb: () => {} }) !== -1) {
        return false;
      }
      if (clock.hasPending()) return false;
      return true;
    });
  });
});

describe("VirtualClock time is monotonic", () => {
  test("advance() called inside a timer callback never moves now backwards", () => {
    const clock = VirtualClock();
    let seenInCallback = -1;
    clock.setTimeout(5, {
      cb: () => {
        clock.advance(100);
        seenInCallback = clock.now();
      },
    });
    clock.advance(20);
    expect(seenInCallback).toBe(105);
    expect(clock.now()).toBe(105);
  });
});

/** The longest delay a platform timer holds. */
const PLATFORM_MAX_DELAY = 2_147_483_647;

/** Delays around whole platform steps, and short ones. */
const anyRealDelay = fc.oneof(
  fc.integer({ min: 1, max: 1_000 }),
  fc
    .tuple(fc.integer({ min: 1, max: 3 }), fc.integer({ min: -2, max: 2 }))
    .map(([steps, offset]) => steps * PLATFORM_MAX_DELAY + offset),
);

const anyRealTimer = fc.record({
  delay: anyRealDelay,
  repeats: fc.boolean(),
  /** Whole periods that pass before the timer is stopped. */
  periods: fc.integer({ min: 0, max: 3 }),
  stopBy: fc.constantFrom("clear", "abort"),
});

/** An abort controller that counts the "abort" listeners on its signal. */
function countingController() {
  const controller = new AbortController();
  const listeners = new Set<unknown>();
  const { signal } = controller;
  vi.spyOn(signal, "addEventListener").mockImplementation((type, listener) => {
    if (type === "abort") listeners.add(listener);
  });
  vi.spyOn(signal, "removeEventListener").mockImplementation((type, listener) => {
    if (type === "abort") listeners.delete(listener);
  });
  function abort(): void {
    for (const listener of listeners) if (typeof listener === "function") listener();
  }
  return { signal, abort, count: () => listeners.size };
}

describe("RealClock property tests", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("a timer fires at each full delay until it ends or is stopped, and leaves nothing behind", () => {
    runProperty(anyRealTimer, ({ delay, repeats, periods, stopBy }) => {
      const clock = RealClock();
      const controller = countingController();
      const start = clock.now();
      const firedAt: number[] = [];
      const timerOptions = {
        signal: controller.signal,
        cb: () => {
          firedAt.push(clock.now() - start);
        },
      };
      const timerId = repeats
        ? clock.setInterval(delay, timerOptions)
        : clock.setTimeout(delay, timerOptions);
      const expected = Array.from({ length: repeats ? periods : Math.min(periods, 1) }).map(
        (_, index) => (index + 1) * delay,
      );

      vi.advanceTimersByTime(periods * delay + delay - 1);
      const isLive = repeats || periods === 0;
      expect([firedAt, controller.count()]).toEqual([expected, isLive ? 1 : 0]);

      if (stopBy === "abort") controller.abort();
      else clock.clearTimeout(timerId);
      vi.advanceTimersByTime(2 * delay);
      expect([firedAt, controller.count(), vi.getTimerCount()]).toEqual([expected, 0, 0]);
      // The timer is gone, so its id means nothing any more.
      clock.clearInterval(timerId);
      return true;
    });
  });

  test("clearing one timer leaves the others running", () => {
    runProperty(fc.array(anyRealDelay, { minLength: 2, maxLength: 5 }), (delays) => {
      const clock = RealClock();
      const fired = new Set<number>();
      const timerIds = delays.map((delay, index) =>
        clock.setTimeout(delay, { cb: () => fired.add(index) }),
      );
      clock.clearTimeout(timerIds[0] ?? -1);
      vi.advanceTimersByTime(Math.max(...delays));
      return !fired.has(0) && fired.size === delays.length - 1;
    });
  });
});
