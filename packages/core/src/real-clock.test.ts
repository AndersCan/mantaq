import { RealClock } from "./real-clock.ts";
import { afterEach, beforeEach, expect, test, describe, vi } from "vite-plus/test";

/**
 * Minimal AbortSignal stand-in that counts "abort" listeners so we can assert
 * the clock detaches its abort handler when a timer is cleared manually.
 */
function signalSpy() {
  let listeners = 0;
  const controller = new AbortController();
  const signal = new Proxy(controller.signal, {
    get(target, ...getArgs) {
      const property = getArgs[0];
      if (property === "addEventListener") {
        return (type: string) => {
          if (type === "abort") listeners++;
        };
      }
      if (property === "removeEventListener") {
        return (type: string) => {
          if (type === "abort") listeners--;
        };
      }
      return Reflect.get(target, property);
    },
  });
  return { signal, count: () => listeners };
}

describe("RealClock abort-listener lifecycle", () => {
  test("clearTimeout removes the abort listener (no leak on #235)", () => {
    const clock = RealClock();
    const { signal, count } = signalSpy();
    const timerId = clock.setTimeout(1000, { signal, cb: () => {} });
    expect(count()).toBe(1);
    clock.clearTimeout(timerId);
    expect(count()).toBe(0);
  });

  test("clearInterval removes the abort listener (no leak on #235)", () => {
    const clock = RealClock();
    const { signal, count } = signalSpy();
    const timerId = clock.setInterval(1000, { signal, cb: () => {} });
    expect(count()).toBe(1);
    clock.clearInterval(timerId);
    expect(count()).toBe(0);
  });

  test("a normally-fired timeout removes its abort listener", () => {
    const clock = RealClock();
    const { signal, count } = signalSpy();
    clock.setTimeout(1, { signal, cb: () => {} });
    expect(count()).toBe(1);
    return new Promise<void>((resolve) =>
      // let the (real) timer fire, then check the listener is gone
      setTimeout(() => {
        expect(count()).toBe(0);
        resolve();
      }, 30),
    );
  });
});

/** Largest delay the platform timers accept; larger values fire after 1 ms. */
const PLATFORM_MAX_DELAY = 2_147_483_647;

describe("RealClock delays above the platform limit", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("setTimeout waits the full delay, not one platform step", () => {
    const clock = RealClock();
    let fired = 0;
    clock.setTimeout(2 * PLATFORM_MAX_DELAY, { cb: () => fired++ });
    vi.advanceTimersByTime(2 * PLATFORM_MAX_DELAY - 1);
    expect(fired).toBe(0);
    vi.advanceTimersByTime(1);
    expect(fired).toBe(1);
  });

  test("clearTimeout after a step re-armed the platform timer cancels it", () => {
    const clock = RealClock();
    let fired = 0;
    const timerId = clock.setTimeout(2 * PLATFORM_MAX_DELAY, { cb: () => fired++ });
    vi.advanceTimersByTime(PLATFORM_MAX_DELAY + 1);
    clock.clearTimeout(timerId);
    vi.advanceTimersByTime(2 * PLATFORM_MAX_DELAY);
    expect(fired).toBe(0);
  });

  test("an abort during a later step cancels the timer and detaches its listener", () => {
    const clock = RealClock();
    const controller = new AbortController();
    const { signal, count } = signalSpy();
    let fired = 0;
    clock.setTimeout(2 * PLATFORM_MAX_DELAY, { signal: controller.signal, cb: () => fired++ });
    clock.setTimeout(2 * PLATFORM_MAX_DELAY, { signal, cb: () => fired++ });
    expect(count()).toBe(1);
    vi.advanceTimersByTime(PLATFORM_MAX_DELAY + 1);
    controller.abort();
    vi.advanceTimersByTime(2 * PLATFORM_MAX_DELAY);
    expect(fired).toBe(1);
    expect(count()).toBe(0);
  });

  test("a long timeout that fired leaves no abort listener behind", () => {
    const clock = RealClock();
    const { signal, count } = signalSpy();
    clock.setTimeout(PLATFORM_MAX_DELAY + 5, { signal, cb: () => {} });
    vi.advanceTimersByTime(PLATFORM_MAX_DELAY + 5);
    expect(count()).toBe(0);
  });

  test("setInterval above the platform limit waits the full period", () => {
    const clock = RealClock();
    let fired = 0;
    const timerId = clock.setInterval(2 * PLATFORM_MAX_DELAY, { cb: () => fired++ });
    vi.advanceTimersByTime(1_000);
    expect(fired).toBe(0);
    vi.advanceTimersByTime(2 * PLATFORM_MAX_DELAY - 1_001);
    expect(fired).toBe(0);
    vi.advanceTimersByTime(1);
    expect(fired).toBe(1);
    vi.advanceTimersByTime(2 * PLATFORM_MAX_DELAY);
    expect(fired).toBe(2);
    clock.clearInterval(timerId);
    vi.advanceTimersByTime(4 * PLATFORM_MAX_DELAY);
    expect(fired).toBe(2);
  });

  test("clearInterval inside a long-period callback stops the interval", () => {
    const clock = RealClock();
    let fired = 0;
    const timerId = clock.setInterval(2 * PLATFORM_MAX_DELAY, {
      cb: () => {
        fired++;
        clock.clearInterval(timerId);
      },
    });
    vi.advanceTimersByTime(2 * PLATFORM_MAX_DELAY);
    vi.advanceTimersByTime(2 * PLATFORM_MAX_DELAY);
    expect(fired).toBe(1);
  });

  test("a timeout above the platform limit still ends after it fired once", () => {
    const clock = RealClock();
    let fired = 0;
    clock.setTimeout(PLATFORM_MAX_DELAY + 5, { cb: () => fired++ });
    vi.advanceTimersByTime(4 * PLATFORM_MAX_DELAY);
    expect([fired, vi.getTimerCount()]).toEqual([1, 0]);
  });

  test("clearing an id that is unknown or already cleared does nothing", () => {
    const clock = RealClock();
    const timerId = clock.setTimeout(5, { cb: () => {} });
    clock.clearTimeout(timerId);
    expect(() => {
      clock.clearTimeout(timerId);
      clock.clearInterval(999);
    }).not.toThrow();
  });
});
