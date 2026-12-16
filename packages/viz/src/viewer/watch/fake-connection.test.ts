import { describe, expect, test } from "vite-plus/test";
import type { WatchNotice } from "./mount-watch.ts";
import { fakeConnection } from "./fake-connection.ts";

const lost: WatchNotice = { kind: "lost", retrying: true };

describe("fakeConnection", () => {
  test("names its source", () => {
    expect(fakeConnection("/watch").connection.source).toBe("/watch");
  });

  test("feeds the connected receiver in order", () => {
    const fake = fakeConnection("/watch");
    const taken: unknown[] = [];
    fake.connection.connect((input) => taken.push(input));
    const fed = [fake.feed(lost), fake.feed({ kind: "lost", retrying: false })];
    expect({ fed, taken }).toEqual({
      fed: [true, true],
      taken: [lost, { kind: "lost", retrying: false }],
    });
  });

  test("drops an input when nothing is connected", () => {
    expect(fakeConnection("/watch").feed(lost)).toBe(false);
  });

  test("the stop disconnects and is reported", () => {
    const fake = fakeConnection("/watch");
    const stop = fake.connection.connect(() => undefined);
    expect(fake.isStopped()).toBe(false);
    stop();
    expect(fake.isStopped()).toBe(true);
    expect(fake.feed(lost)).toBe(false);
  });

  test("a second connect replaces the first receiver", () => {
    const fake = fakeConnection("/watch");
    const first: unknown[] = [];
    const second: unknown[] = [];
    fake.connection.connect((input) => first.push(input));
    fake.connection.connect((input) => second.push(input));
    fake.feed(lost);
    expect({ first, second }).toEqual({ first: [], second: [lost] });
  });
});
